import { FeishuPanel, MembersPanel, OidcStatus } from './InstancePanels';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import { CliSetup } from './CliSetup';
import { ConnectionsPanel } from './ConnectionsPanel';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  HANDLE_REGEX,
  LLM_PROVIDERS,
  STORAGE_DRIVERS,
  type Actor,
  type InstanceRole,
  type ActorSummary,
  type ApiToken,
  type AppSettingsView,
  type CreateApiTokenResponse,
  type LlmProvider,
  type SpaceSummary,
  type StorageDriver,
  type TestLlmResponse,
} from '@cuedo/shared';
import {
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  HardDrive,
  Users,
  SlidersHorizontal,
  Blocks,
  KeyRound,
  Loader2,
  Terminal,
  Trash2,
  User,
  XCircle,
} from 'lucide-react';
import { AddIcon, AgentIcon, PrivateIcon } from '@/components/ui/WorkspaceIcons';
import { api, ApiClientError } from '@/lib/api.ts';
import { copyToClipboard, formatRelativeTime, getActorInitials } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { CustomCheckbox } from '../ui/CustomCheckbox.tsx';
import { CustomSelect, type SelectOption } from '../ui/CustomSelect.tsx';
import { Input } from '../ui/input.tsx';
import { Separator } from '../ui/separator.tsx';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.tsx';

interface GlobalSettingsModalProps {
  instanceRole: InstanceRole;
  onRoleChange: (role: InstanceRole) => void;
  currentActor: ActorSummary;
  spaces: SpaceSummary[];
  onClose: () => void;
  onActorsChanged: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

const settingsPages = [
  { value: 'connections', label: '账号与通知', group: '个人设置', icon: <User size={15} /> },
  { value: 'general', label: '常规与登录', group: '实例管理', icon: <SlidersHorizontal size={15} /> },
  { value: 'members', label: '成员管理', group: '实例管理', icon: <Users size={15} /> },
  { value: 'integrations', label: '第三方集成', group: '实例管理', icon: <Blocks size={15} /> },
  { value: 'storage', label: '附件存储', group: '实例管理', icon: <HardDrive size={15} /> },
  { value: 'llm', label: '指令解析模型', group: '实例管理', icon: <Cpu size={15} /> },
  { value: 'agents', label: 'Agent 与令牌', group: '开发者', icon: <AgentIcon size={15} /> },
] as const;
type GlobalTab = (typeof settingsPages)[number]['value'];
export function settingsPagesFor(role: InstanceRole) {
  return settingsPages.filter(
    (page) => role === 'admin' || page.value === 'connections' || page.value === 'agents',
  );
}

type SnippetTab = 'claude' | 'antigravity' | 'cli';

const LLM_PROVIDER_OPTIONS: SelectOption<LlmProvider>[] = LLM_PROVIDERS.map((p) => ({
  value: p,
  label:
    p === 'openai_compatible'
      ? 'OpenAI 兼容（OpenAI / DeepSeek / OpenRouter / Gemini / Ollama）'
      : 'Anthropic Messages API',
}));

const STORAGE_DRIVER_OPTIONS: SelectOption<StorageDriver>[] = STORAGE_DRIVERS.map((d) => ({
  value: d,
  label:
    d === 'local'
      ? 'local — 本地持久化目录（./data/blobs，支持 HTTP Range 流畅播视频）'
      : 's3 — S3 / Cloudflare R2 / MinIO（Bun 原生 S3Client + 302 预签名）',
}));

function SettingsFrame({
  instanceRole,
  tab,
  setTab,
  onClose,
  children,
}: {
  instanceRole: InstanceRole;
  tab: GlobalTab;
  setTab: (value: GlobalTab) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const pages = settingsPagesFor(instanceRole);
  const page = pages.find((p) => p.value === tab) ?? pages[0]!;
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="settings-center max-w-[900px]">
        <div className="settings-nav">
          <DialogTitle>设置中心</DialogTitle>
          <DialogDescription className="sr-only">个人账号、实例管理和开发者工具</DialogDescription>
          <nav aria-label="设置分类">
            {pages.map((entry, i) => (
              <div key={entry.value}>
                {entry.group !== pages[i - 1]?.group && (
                  <div className="settings-group">{entry.group}</div>
                )}
                <Button
                  variant="ghost"
                  aria-current={tab === entry.value ? 'page' : undefined}
                  onClick={() => setTab(entry.value)}
                >
                  {entry.icon}
                  {entry.label}
                </Button>
              </div>
            ))}
          </nav>
          <CustomSelect
            className="small-settings-nav"
            ariaLabel="设置分类"
            options={pages}
            value={page.value}
            onChange={setTab}
          />
        </div>
        <div className="settings-main">
          <h2>{page.label}</h2>
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 全局设置弹窗：Agent 与 Scoped Token 一键接入引导、LLM 决策路由配置与测通、实例与存储管理 */
export function GlobalSettingsModal({
  instanceRole,
  onRoleChange,
  currentActor,
  spaces,
  onClose,
  onActorsChanged,
  onNotify,
}: GlobalSettingsModalProps) {
  const [tab, setTab] = useState<GlobalTab>('connections');

  const admin = instanceRole === 'admin';
  // Agent & Token 状态
  const [agents, setAgents] = useState<Actor[]>([]);
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(false);

  // 新建与编辑 Agent 表单
  const [agentHandle, setAgentHandle] = useState('');
  const [agentName, setAgentName] = useState('');
  const [agentDesc, setAgentDesc] = useState('');
  const [creatingAgent, setCreatingAgent] = useState(false);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [editAgentName, setEditAgentName] = useState('');
  const [editAgentDesc, setEditAgentDesc] = useState('');

  // 签发 Scoped Token 表单
  const [tokenActorId, setTokenActorId] = useState(currentActor.id);
  const [tokenName, setTokenName] = useState('');
  const [restrictSpaces, setRestrictSpaces] = useState(true);
  const [selectedSpaceIds, setSelectedSpaceIds] = useState<string[]>([]);
  const [issuingToken, setIssuingToken] = useState(false);
  const [issuedResult, setIssuedResult] = useState<CreateApiTokenResponse | null>(null);
  const [snippetTab, setSnippetTab] = useState<SnippetTab>('claude');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // 运行配置（LLM + 实例与存储）
  const [settings, setSettings] = useState<AppSettingsView | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<TestLlmResponse | null>(null);

  // LLM 表单草稿
  const [llmProvider, setLlmProvider] = useState<LlmProvider>('openai_compatible');
  const [llmBaseUrl, setLlmBaseUrl] = useState('');
  const [llmModel, setLlmModel] = useState('');
  const [llmApiKey, setLlmApiKey] = useState('');

  // 实例与存储草稿
  const [instanceName, setInstanceName] = useState('CueDo');
  const [publicUrl, setPublicUrl] = useState('');
  const [storageDriver, setStorageDriver] = useState<StorageDriver>('local');
  const [s3Endpoint, setS3Endpoint] = useState('');
  const [s3Bucket, setS3Bucket] = useState('');
  const [s3Region, setS3Region] = useState('auto');
  const [s3AccessKey, setS3AccessKey] = useState('');
  const [s3SecretKey, setS3SecretKey] = useState('');

  const spacesRef = useRef(spaces);
  const onNotifyRef = useRef(onNotify);
  spacesRef.current = spaces;
  onNotifyRef.current = onNotify;

  const loadAgentsAndTokens = useCallback(async () => {
    setLoadingAgents(true);
    try {
      const [actorList, tokenList] = await Promise.all([api.listActors('agent'), api.listTokens()]);
      setAgents(actorList.filter((a) => a.owner_id === currentActor.id));
      setTokens(tokenList);
    } catch (err) {
      onNotifyRef.current(
        'error',
        err instanceof ApiClientError ? err.message : '加载 Agent 与 Token 失败',
      );
    } finally {
      setLoadingAgents(false);
    }
  }, [currentActor.id]);

  const loadSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const s = await api.getSettings();
      setSettings(s);
      setLlmProvider(s.llm.provider);
      setLlmBaseUrl(s.llm.base_url);
      setLlmModel(s.llm.model);
      setLlmApiKey('');
      setInstanceName(s.instance.name);
      setPublicUrl(s.instance.public_url);
      setStorageDriver(s.storage.driver);
      setS3Endpoint(s.storage.s3_endpoint);
      setS3Bucket(s.storage.s3_bucket);
      setS3Region(s.storage.s3_region);
      setS3AccessKey('');
      setS3SecretKey('');
    } catch (err) {
      onNotifyRef.current('error', err instanceof ApiClientError ? err.message : '读取系统设置失败');
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  useEffect(() => {
    const first = spacesRef.current[0];
    if (first) setSelectedSpaceIds([first.id]);
  }, []);
  const settingsNeeded = admin && ['general', 'integrations', 'llm', 'storage'].includes(tab);
  useEffect(() => {
    if (settingsNeeded && !settings) void loadSettings();
  }, [settingsNeeded, settings, loadSettings]);
  useEffect(() => {
    if (tab === 'agents') void loadAgentsAndTokens();
  }, [tab, loadAgentsAndTokens]);

  const tokenActorOptions: SelectOption<string>[] = useMemo(
    () => [
      {
        value: currentActor.id,
        label: `${currentActor.name}（本人 CLI）`,
        sublabel: `@${currentActor.handle}`,
        icon: <User size={12} className="text-[var(--text-muted)]" />,
      },
      ...agents.map((ag) => ({
        value: ag.id,
        label: `${currentActor.name} · ${ag.name}`,
        sublabel: `@${ag.handle}`,
        icon: <AgentIcon size={12} className="text-[var(--doing-color)]" />,
      })),
    ],
    [currentActor, agents],
  );

  const handleCopy = async (key: string, text: string, msg = '已复制到剪贴板') => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      onNotify('success', msg);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    }
  };

  /** 创建外部 Agent */
  const handleCreateAgent = async (e: FormEvent) => {
    e.preventDefault();
    const cleanHandle = agentHandle.trim().replace(/^@+/, '').toLowerCase();
    if (!HANDLE_REGEX.test(cleanHandle)) {
      onNotify('error', 'Agent handle 需为 2-32 位小写字母、数字、下划线或连字符');
      return;
    }
    setCreatingAgent(true);
    try {
      const created = await api.createAgent({
        handle: cleanHandle,
        name: agentName.trim(),
        description: agentDesc.trim() || null,
      });
      setAgents((prev) => [created, ...prev]);
      setTokenActorId(created.id);
      setAgentHandle('');
      setAgentName('');
      setAgentDesc('');
      onActorsChanged();
      onNotify('success', `已创建 Agent「${created.name}」，可立即为其签发 Scoped Token`);
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '创建 Agent 失败');
    } finally {
      setCreatingAgent(false);
    }
  };

  const handleSaveEditAgent = async (agentId: string) => {
    const trimmedName = editAgentName.trim();
    if (!trimmedName) return;
    try {
      const updated = await api.updateAgent(agentId, {
        name: trimmedName,
        description: editAgentDesc.trim() || null,
      });
      setAgents((prev) => prev.map((a) => (a.id === agentId ? updated : a)));
      setEditingAgentId(null);
      onActorsChanged();
      onNotify('success', 'Agent 信息已更新');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '更新 Agent 失败');
    }
  };

  const handleDeleteAgent = async (agent: Actor) => {
    try {
      await api.deleteAgent(agent.id);
      setAgents((prev) => prev.filter((a) => a.id !== agent.id));
      setTokens((prev) => prev.filter((t) => t.actor_id !== agent.id));
      if (tokenActorId === agent.id) setTokenActorId(currentActor.id);
      onActorsChanged();
      onNotify('success', `已删除 Agent「${agent.name}」及其全部 Token`);
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '删除 Agent 失败');
    }
  };

  /** 签发 Scoped API Token */
  const handleIssueToken = async (e: FormEvent) => {
    e.preventDefault();
    if (restrictSpaces && selectedSpaceIds.length === 0) {
      onNotify('error', '请至少勾选 1 个允许访问的 Space，或取消勾选空间白名单限制');
      return;
    }
    setIssuingToken(true);
    try {
      const res = await api.createToken({
        actor_id: tokenActorId,
        name: tokenName.trim(),
        allowed_space_ids: restrictSpaces ? selectedSpaceIds : null,
      });
      setIssuedResult(res);
      setTokens((prev) => [res.token_info, ...prev]);
      setTokenName('');
      onNotify('success', 'Scoped Token 已签发，请立即复制保存明文凭证');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '签发 Token 失败');
    } finally {
      setIssuingToken(false);
    }
  };

  const handleRevokeToken = async (tokenId: string) => {
    try {
      await api.revokeToken(tokenId);
      setTokens((prev) => prev.filter((t) => t.id !== tokenId));
      onNotify('success', 'Token 已吊销');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '吊销 Token 失败');
    }
  };

  /** 保存 LLM 配置 */
  const handleSaveLlm = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const updated = await api.updateSettings({
        llm: {
          provider: llmProvider,
          base_url: llmBaseUrl.trim(),
          model: llmModel.trim(),
          ...(llmApiKey.trim() ? { api_key: llmApiKey.trim() } : {}),
        },
      });
      setSettings(updated);
      setLlmApiKey('');
      onNotify('success', '决策路由模型配置已保存');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '保存 LLM 配置失败');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    setLlmTestResult(null);
    try {
      const res = await api.testLlm();
      setLlmTestResult(res);
    } catch (err) {
      setLlmTestResult({
        ok: false,
        latency_ms: 0,
        model: llmModel,
        message: err instanceof ApiClientError ? err.message : '连接探测失败',
      });
    } finally {
      setTestingLlm(false);
    }
  };

  async function saveGeneral(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const result = await api.updateSettings({
        instance: { name: instanceName.trim() || 'CueDo', public_url: publicUrl.trim() },
      });
      setSettings(result);
      setPublicUrl(result.instance.public_url);
      setInstanceName(result.instance.name);
      onNotify('success', '实例设置已保存');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '未能保存实例设置');
    } finally {
      setSavingSettings(false);
    }
  }

  /** 保存存储配置 */
  const handleSaveStorage = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const updated = await api.updateSettings({
        storage: {
          driver: storageDriver,
          s3_endpoint: s3Endpoint.trim(),
          s3_bucket: s3Bucket.trim(),
          s3_region: s3Region.trim() || 'auto',
          ...(s3AccessKey.trim() ? { s3_access_key_id: s3AccessKey.trim() } : {}),
          ...(s3SecretKey.trim() ? { s3_secret_access_key: s3SecretKey.trim() } : {}),
        },
      });
      setSettings(updated);
      setS3AccessKey('');
      setS3SecretKey('');
      onNotify('success', '存储配置已保存');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '保存配置失败');
    } finally {
      setSavingSettings(false);
    }
  };

  const baseOrigin = (settings?.instance.public_url || window.location.origin).replace(/\/+$/, '');
  const spaceById = new Map(spaces.map((s) => [s.id, s]));
  const firstAllowedSpace = issuedResult?.token_info.allowed_space_ids?.[0]
    ? spaceById.get(issuedResult.token_info.allowed_space_ids[0])
    : spaces[0];
  const defaultSpaceSlug = firstAllowedSpace?.slug ?? 'inbox';

  const buildSnippets = (plainToken: string) => ({
    claude: `claude mcp add --transport http cuedo "${baseOrigin}/mcp" --header "Authorization: Bearer ${plainToken}"`,
    antigravity: JSON.stringify(
      {
        mcpServers: {
          cuedo: {
            serverUrl: `${baseOrigin}/mcp`,
            headers: {
              Authorization: `Bearer ${plainToken}`,
            },
          },
        },
      },
      null,
      2,
    ),
    cli: `cuedo config set --url "${baseOrigin}" --token "${plainToken}" --space "${defaultSpaceSlug}"`,
  });

  const isEnvLocked = (key: string) => Boolean(settings?.env_overridden[key]);

  return (
    <SettingsFrame instanceRole={instanceRole} tab={tab} setTab={setTab} onClose={onClose}>
      <div className="settings-body space-y-5" key={tab}>
        {tab === 'connections' && (
          <>
            <div className="instance-person">
              <span className="settings-avatar">{getActorInitials(currentActor.name)}</span>
              <div className="min-w-0 flex-1">
                <div className="font-medium truncate">{currentActor.name}</div>
                <span className="text-xs text-[var(--text-muted)]">@{currentActor.handle}</span>
              </div>
              <span className="settings-managed">{admin ? '实例管理员' : '实例成员'}</span>
            </div>
            <ConnectionsPanel
              openConfig={
                admin
                  ? (provider) => setTab(provider === 'feishu' ? 'integrations' : 'general')
                  : undefined
              }
            />
          </>
        )}
        {admin && tab === 'members' && (
          <MembersPanel currentId={currentActor.id} onRoleChange={onRoleChange} />
        )}
        {settingsNeeded &&
          !settings &&
          (loadingSettings ? (
            <p role="status">正在读取实例配置…</p>
          ) : (
            <Button variant="secondary" onClick={() => void loadSettings()}>
              重新加载
            </Button>
          ))}
        {admin && settings && tab === 'integrations' && (
          <FeishuPanel
            settings={settings}
            onSaved={setSettings}
            openGeneral={() => setTab('general')}
            openPersonal={() => setTab('connections')}
          />
        )}
        {admin && settings && tab === 'general' && (
          <>
            <form className="admin-section" onSubmit={saveGeneral}>
              <div className="grid grid-cols-1 gap-3.5">
                <div>
                  <label
                    htmlFor="GlobalSettingsModal-instanceName"
                    className="block text-[13px] font-medium mb-1 text-[var(--text-secondary)]"
                  >
                    实例名称 {isEnvLocked('instance.name') && '（环境变量锁定）'}
                  </label>
                  <Input
                    id="GlobalSettingsModal-instanceName"
                    disabled={isEnvLocked('instance.name')}
                    value={instanceName}
                    onChange={(e) => setInstanceName(e.target.value)}
                  />
                </div>
                <div>
                  <label
                    htmlFor="GlobalSettingsModal-publicUrl"
                    className="block text-[13px] font-medium mb-1 text-[var(--text-secondary)]"
                  >
                    外部访问地址 {isEnvLocked('instance.public_url') && '（环境变量锁定）'}
                  </label>
                  <Input
                    id="GlobalSettingsModal-publicUrl"
                    type="url"
                    disabled={isEnvLocked('instance.public_url')}
                    value={publicUrl}
                    onChange={(e) => setPublicUrl(e.target.value)}
                    placeholder={window.location.origin}
                    className="font-seq"
                  />
                </div>
              </div>

              <p className="settings-hint">
                用于邀请、Git 回调和飞书通知。填写浏览器访问的 HTTPS 站点地址，不含子路径。本机可使用
                HTTP。
              </p>
              <Button
                className="justify-self-end"
                type="submit"
                disabled={
                  savingSettings || (isEnvLocked('instance.name') && isEnvLocked('instance.public_url'))
                }
              >
                保存常规设置
              </Button>
            </form>
            <Separator />
            <OidcStatus oidc={settings.oidc} />
          </>
        )}
        {tab === 'agents' && (
          <>
            <CliSetup origin={baseOrigin} copiedKey={copiedKey} onCopy={handleCopy} />
            {issuedResult && (
              <section className="rounded-2xl p-4 space-y-3.5 animate-fade-up bg-[var(--cue-bg)] border border-[var(--cue-border)]">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold flex items-center gap-1.5 text-[var(--cue-color)]">
                      <KeyRound size={13} />
                      Token「{issuedResult.token_info.name}」已签发（明文仅展示这一次）
                    </div>
                    <p className="text-xs mt-0.5 text-[var(--text-secondary)]">
                      已自动生成 Claude Code、Antigravity 与 cuedo CLI 的即拷即用接入命令。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIssuedResult(null)}
                    className="text-xs underline cursor-pointer shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    我已保存，收起
                  </button>
                </div>

                {/* 明文 Token 拷贝条 */}
                <div className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 bg-[var(--surface-card)] border border-[var(--border-default)]">
                  <code className="font-seq text-[12px] break-all select-all text-[var(--text-primary)]">
                    {issuedResult.plain_token}
                  </code>
                  <Button
                    size="sm"
                    onClick={() =>
                      void handleCopy('plain-token', issuedResult.plain_token, '明文 Token 已复制')
                    }
                    className="shrink-0"
                  >
                    {copiedKey === 'plain-token' ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedKey === 'plain-token' ? '已复制' : '复制 Token'}</span>
                  </Button>
                </div>

                {/* 精致三端代码预览盒 */}
                <div className="rounded-xl overflow-hidden bg-[var(--bg-code)] border border-[var(--border-default)]">
                  <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[var(--surface-card)] border-b border-[var(--border-subtle)]">
                    <Tabs
                      value={snippetTab}
                      onValueChange={(v) => {
                        if (v === 'claude' || v === 'antigravity' || v === 'cli') setSnippetTab(v);
                      }}
                    >
                      <TabsList variant="segmented">
                        <TabsTrigger value="claude" className="text-xs px-2">
                          Claude Code MCP
                        </TabsTrigger>
                        <TabsTrigger value="antigravity" className="text-xs px-2">
                          Antigravity MCP
                        </TabsTrigger>
                        <TabsTrigger value="cli" className="text-xs px-2">
                          cuedo CLI
                        </TabsTrigger>
                      </TabsList>
                    </Tabs>

                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => {
                        const snippets = buildSnippets(issuedResult.plain_token);
                        void handleCopy(
                          `snip-${snippetTab}`,
                          snippets[snippetTab],
                          '接入配置片段已复制',
                        );
                      }}
                    >
                      {copiedKey === `snip-${snippetTab}` ? (
                        <Check size={11} className="text-[var(--done-color)]" />
                      ) : (
                        <Copy size={11} />
                      )}
                      <span>{copiedKey === `snip-${snippetTab}` ? '已复制' : '一键复制'}</span>
                    </Button>
                  </div>

                  <pre className="m-0 p-3.5 text-xs font-seq overflow-x-auto leading-[1.65] text-[var(--text-primary)]">
                    <code>{buildSnippets(issuedResult.plain_token)[snippetTab]}</code>
                  </pre>
                </div>
              </section>
            )}

            {/* 2. 创建归属自己的外部 Agent */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
                  <AgentIcon size={14} className="text-[var(--doing-color)]" />
                  我的 AI 助手（Agent）
                </h3>
                <span className="text-xs text-[var(--text-muted)]">
                  创建后，前往「空间设置 → 成员管理」添加助手。
                </span>
              </div>

              <form
                onSubmit={handleCreateAgent}
                className="rounded-xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end bg-[var(--surface-workspace)] border border-[var(--border-default)]"
              >
                <div className="sm:col-span-3">
                  <label
                    htmlFor="GlobalSettingsModal-agentHandle"
                    className="block text-xs mb-1 text-[var(--text-muted)]"
                  >
                    指派账号（@名称）
                  </label>
                  <Input
                    id="GlobalSettingsModal-agentHandle"
                    required
                    value={agentHandle}
                    onChange={(e) => setAgentHandle(e.target.value.toLowerCase())}
                    placeholder="如 zed-cc"
                    className="font-seq"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label
                    htmlFor="GlobalSettingsModal-agentName"
                    className="block text-xs mb-1 text-[var(--text-muted)]"
                  >
                    展示名称
                  </label>
                  <Input
                    id="GlobalSettingsModal-agentName"
                    required
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    placeholder="如 CC"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label
                    htmlFor="GlobalSettingsModal-agentDesc"
                    className="block text-xs mb-1 text-[var(--text-muted)]"
                  >
                    说明（可选）
                  </label>
                  <Input
                    id="GlobalSettingsModal-agentDesc"
                    value={agentDesc}
                    onChange={(e) => setAgentDesc(e.target.value)}
                    placeholder="主仓研发 Claude Code"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={creatingAgent} className="w-full">
                    <AddIcon size={12} />
                    <span>创建</span>
                  </Button>
                </div>
              </form>

              {agents.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {agents.map((ag) => {
                    const isEditing = editingAgentId === ag.id;
                    return (
                      <div
                        key={ag.id}
                        className="rounded-xl px-3.5 py-2.5 text-[12px] bg-[var(--surface-card)] border border-[var(--border-subtle)]"
                      >
                        {isEditing ? (
                          <div className="space-y-2">
                            <Input
                              inputSize="sm"
                              value={editAgentName}
                              onChange={(e) => setEditAgentName(e.target.value)}
                              placeholder="展示名称"
                            />
                            <Input
                              inputSize="sm"
                              value={editAgentDesc}
                              onChange={(e) => setEditAgentDesc(e.target.value)}
                              placeholder="简介（可选）"
                            />
                            <div className="flex justify-end gap-1.5">
                              <Button variant="ghost" size="xs" onClick={() => setEditingAgentId(null)}>
                                取消
                              </Button>
                              <Button size="xs" onClick={() => void handleSaveEditAgent(ag.id)}>
                                保存
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-medium text-[var(--text-primary)]">
                                  {currentActor.name} · {ag.name}
                                </span>
                                <span className="font-seq text-xs text-[var(--text-muted)]">
                                  @{ag.handle}
                                </span>
                              </div>
                              {ag.description && (
                                <div className="text-xs truncate mt-0.5 text-[var(--text-muted)]">
                                  {ag.description}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                variant="ghost"
                                size="xs"
                                title="编辑 Agent"
                                onClick={() => {
                                  setEditingAgentId(ag.id);
                                  setEditAgentName(ag.name);
                                  setEditAgentDesc(ag.description ?? '');
                                }}
                                className="text-[var(--text-muted)]"
                              >
                                编辑
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                title="删除 Agent"
                                onClick={() => void handleDeleteAgent(ag)}
                                className="text-[var(--danger-color)] hover:text-[var(--danger-color)] hover:bg-[var(--danger-bg)]"
                              >
                                <Trash2 size={12.5} />
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 3. 签发 Scoped API Token */}
            <section className="space-y-3">
              <h3 className="text-sm font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
                <Terminal size={13.5} className="text-[var(--text-secondary)]" />
                签发访问令牌（API Token）
              </h3>

              <form
                onSubmit={handleIssueToken}
                className="rounded-xl p-4 space-y-3.5 bg-[var(--surface-workspace)] border border-[var(--border-default)]"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs mb-1 text-[var(--text-muted)]">
                      绑定身份（自己或名下 Agent）
                    </label>
                    <CustomSelect
                      value={tokenActorId}
                      options={tokenActorOptions}
                      onChange={setTokenActorId}
                      ariaLabel="绑定身份"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="GlobalSettingsModal-tokenName"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      令牌名称
                    </label>
                    <Input
                      id="GlobalSettingsModal-tokenName"
                      required
                      value={tokenName}
                      onChange={(e) => setTokenName(e.target.value)}
                      placeholder="例如 MacBook Pro Claude Code"
                    />
                  </div>
                </div>

                {/* Space 白名单多选 */}
                <div className="space-y-2">
                  <CustomCheckbox
                    checked={restrictSpaces}
                    onChange={setRestrictSpaces}
                    label="只允许访问选中的空间（推荐）"
                    description="不勾选时，令牌可访问该身份加入的所有空间。"
                  />

                  {restrictSpaces && (
                    <div className="flex flex-wrap gap-1.5 pt-1 pl-6">
                      {spaces.map((sp) => {
                        const checked = selectedSpaceIds.includes(sp.id);
                        return (
                          <button
                            key={sp.id}
                            aria-pressed={checked}
                            type="button"
                            onClick={() => {
                              setSelectedSpaceIds((prev) =>
                                checked ? prev.filter((id) => id !== sp.id) : [...prev, sp.id],
                              );
                            }}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] cursor-pointer transition-colors border',
                              checked
                                ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)] border-[var(--accent-bg)]'
                                : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border-[var(--border-default)] hover:border-[var(--border-strong)]',
                            )}
                          >
                            <span>{sp.name}</span>
                            <span className="font-seq text-[10px] opacity-75">/{sp.slug}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <Button type="submit" disabled={issuingToken}>
                    <KeyRound size={12} />
                    <span>{issuingToken ? '签发中…' : '签发令牌并生成接入命令'}</span>
                  </Button>
                </div>
              </form>

              {/* 已有 Token 脱敏列表 */}
              {loadingAgents ? (
                <div className="py-4 text-center text-[12px] text-[var(--text-muted)]">
                  加载 Token 列表…
                </div>
              ) : tokens.length === 0 ? (
                <div className="py-4 text-center text-[12px] text-[var(--text-muted)]">
                  尚未签发任何 API Token。
                </div>
              ) : (
                <div className="space-y-2">
                  {tokens.map((tk) => (
                    <div
                      key={tk.id}
                      className="rounded-xl px-3.5 py-2.5 text-[12px] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[var(--surface-card)] border border-[var(--border-subtle)]"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-[var(--text-primary)]">{tk.name}</span>
                          <Badge variant="secondary" className="font-seq text-xs">
                            {tk.token_prefix}…
                          </Badge>
                          {tk.actor && (
                            <span className="font-seq text-xs text-[var(--text-muted)]">
                              @{tk.actor.handle}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap text-xs text-[var(--text-muted)]">
                          {tk.allowed_space_ids === null ? (
                            <span>权限：全部可见空间</span>
                          ) : (
                            <span>
                              白名单：
                              {tk.allowed_space_ids
                                .map((sid) => spaceById.get(sid)?.name ?? sid.slice(0, 6))
                                .join('、')}
                            </span>
                          )}
                          <span>·</span>
                          <span>
                            最近使用：
                            {tk.last_used_at ? formatRelativeTime(tk.last_used_at) : '尚未使用'}
                          </span>
                        </div>
                      </div>

                      <Button
                        variant="destructive"
                        size="xs"
                        onClick={() => void handleRevokeToken(tk.id)}
                        className="shrink-0"
                      >
                        吊销
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {/* 指令解析模型 */}
        {admin && settings && tab === 'llm' && (
          <form onSubmit={handleSaveLlm} className="space-y-4">
            <div className="rounded-xl p-4 text-[12px] leading-relaxed bg-[var(--surface-workspace)] border border-[var(--border-default)] text-[var(--text-secondary)]">
              此配置仅用于兼容 CLI 和 API 指令。网页创建与编辑任务无需配置模型。
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="flex items-center justify-between text-[13px] font-medium mb-1 text-[var(--text-secondary)]">
                  <span>模型接口协议</span>
                  {isEnvLocked('llm.provider') && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--cue-color)]">
                      <PrivateIcon size={10} /> 环境变量锁定
                    </span>
                  )}
                </label>
                <CustomSelect
                  value={llmProvider}
                  options={LLM_PROVIDER_OPTIONS}
                  disabled={isEnvLocked('llm.provider')}
                  onChange={setLlmProvider}
                  ariaLabel="LLM 模型接口协议"
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-[13px] font-medium mb-1 text-[var(--text-secondary)]">
                  <span>模型名称（Model）</span>
                  {isEnvLocked('llm.model') && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--cue-color)]">
                      <PrivateIcon size={10} /> 环境变量锁定
                    </span>
                  )}
                </label>
                <Input
                  disabled={isEnvLocked('llm.model')}
                  value={llmModel}
                  onChange={(e) => setLlmModel(e.target.value)}
                  placeholder="例如 gpt-4o-mini / claude-sonnet-4-20250514"
                  className="font-seq"
                />
              </div>
            </div>

            <div>
              <label className="flex items-center justify-between text-[13px] font-medium mb-1 text-[var(--text-secondary)]">
                <span>接口基址（Base URL）</span>
                {isEnvLocked('llm.base_url') && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--cue-color)]">
                    <PrivateIcon size={10} /> 环境变量锁定
                  </span>
                )}
              </label>
              <Input
                disabled={isEnvLocked('llm.base_url')}
                value={llmBaseUrl}
                onChange={(e) => setLlmBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="font-seq"
              />
            </div>

            <div>
              <label className="flex items-center justify-between text-[13px] font-medium mb-1 text-[var(--text-secondary)]">
                <span>
                  API Key{' '}
                  {settings?.llm.has_api_key && (
                    <span className="font-normal ml-1 text-[var(--done-color)]">
                      （已配置，留空保持不变）
                    </span>
                  )}
                </span>
                {isEnvLocked('llm.api_key') && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--cue-color)]">
                    <PrivateIcon size={10} /> 环境变量锁定
                  </span>
                )}
              </label>
              <Input
                type="password"
                disabled={isEnvLocked('llm.api_key')}
                value={llmApiKey}
                onChange={(e) => setLlmApiKey(e.target.value)}
                placeholder={settings?.llm.has_api_key ? '••••••••（输入新 Key 将覆盖）' : 'sk-...'}
                className="font-seq"
              />
            </div>

            {llmTestResult && (
              <div
                className={cn(
                  'rounded-xl p-3 text-[12px] flex items-start gap-2.5 border',
                  llmTestResult.ok
                    ? 'bg-[var(--done-bg)] border-[var(--done-border)] text-[var(--done-color)]'
                    : 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-color)]',
                )}
              >
                {llmTestResult.ok ? (
                  <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                ) : (
                  <XCircle size={14} className="shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div className="font-medium">
                    {llmTestResult.ok
                      ? `连通性测试通过 · ${llmTestResult.model} (${llmTestResult.latency_ms} ms)`
                      : '连通性测试失败'}
                  </div>
                  <div>{llmTestResult.message}</div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <Button variant="secondary" disabled={testingLlm} onClick={() => void handleTestLlm()}>
                {testingLlm && <Loader2 size={12} className="animate-spin" />}
                <span>{testingLlm ? '正在探测…' : '测试连通性'}</span>
              </Button>

              <Button type="submit" disabled={savingSettings}>
                {savingSettings ? '保存中…' : '保存模型配置'}
              </Button>
            </div>
          </form>
        )}

        {/* 附件存储 */}
        {admin && settings && tab === 'storage' && (
          <form onSubmit={handleSaveStorage} className="space-y-4">
            <div className="space-y-3">
              <div>
                <label className="flex items-center justify-between text-[13px] font-medium mb-1 text-[var(--text-secondary)]">
                  <span>附件保存位置</span>
                  {isEnvLocked('storage.driver') && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--cue-color)]">
                      <PrivateIcon size={10} /> 环境变量锁定
                    </span>
                  )}
                </label>
                <CustomSelect
                  value={storageDriver}
                  options={STORAGE_DRIVER_OPTIONS}
                  disabled={isEnvLocked('storage.driver')}
                  onChange={setStorageDriver}
                  ariaLabel="附件存储驱动"
                />
              </div>

              {storageDriver === 's3' && (
                <div className="rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[var(--surface-workspace)] border border-[var(--border-default)]">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="GlobalSettingsModal-s3Endpoint"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      S3 Endpoint
                    </label>
                    <Input
                      id="GlobalSettingsModal-s3Endpoint"
                      disabled={isEnvLocked('storage.s3_endpoint')}
                      value={s3Endpoint}
                      onChange={(e) => setS3Endpoint(e.target.value)}
                      placeholder="https://<account>.r2.cloudflarestorage.com"
                      className="font-seq"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="GlobalSettingsModal-s3Bucket"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      Bucket
                    </label>
                    <Input
                      id="GlobalSettingsModal-s3Bucket"
                      disabled={isEnvLocked('storage.s3_bucket')}
                      value={s3Bucket}
                      onChange={(e) => setS3Bucket(e.target.value)}
                      placeholder="cuedo-blobs"
                      className="font-seq"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="GlobalSettingsModal-s3Region"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      Region
                    </label>
                    <Input
                      id="GlobalSettingsModal-s3Region"
                      disabled={isEnvLocked('storage.s3_region')}
                      value={s3Region}
                      onChange={(e) => setS3Region(e.target.value)}
                      placeholder="auto"
                      className="font-seq"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="GlobalSettingsModal-s3AccessKey"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      Access Key ID {settings?.storage.has_s3_credentials ? '（已配置）' : ''}
                    </label>
                    <Input
                      id="GlobalSettingsModal-s3AccessKey"
                      type="password"
                      disabled={isEnvLocked('storage.s3_access_key_id')}
                      value={s3AccessKey}
                      onChange={(e) => setS3AccessKey(e.target.value)}
                      placeholder="留空保持不变"
                      className="font-seq"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="GlobalSettingsModal-s3SecretKey"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      Secret Access Key {settings?.storage.has_s3_credentials ? '（已配置）' : ''}
                    </label>
                    <Input
                      id="GlobalSettingsModal-s3SecretKey"
                      type="password"
                      disabled={isEnvLocked('storage.s3_secret_access_key')}
                      value={s3SecretKey}
                      onChange={(e) => setS3SecretKey(e.target.value)}
                      placeholder="留空保持不变"
                      className="font-seq"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit" disabled={savingSettings}>
                {savingSettings ? '保存中…' : '保存存储配置'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </SettingsFrame>
  );
}
