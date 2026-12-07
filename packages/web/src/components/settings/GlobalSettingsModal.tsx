import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  HANDLE_REGEX,
  LLM_PROVIDERS,
  STORAGE_DRIVERS,
  type Actor,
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
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  Terminal,
  Trash2,
  User,
  XCircle,
} from 'lucide-react';
import { api, ApiClientError } from '../../lib/api.ts';
import { copyToClipboard, formatRelativeTime } from '../../lib/format.ts';
import { CustomCheckbox } from '../ui/CustomCheckbox.tsx';
import { CustomSelect, type SelectOption } from '../ui/CustomSelect.tsx';
import { Modal } from '../ui/Modal.tsx';

interface GlobalSettingsModalProps {
  open: boolean;
  currentActor: ActorSummary;
  spaces: SpaceSummary[];
  onClose: () => void;
  onActorsChanged: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

type GlobalTab = 'agents' | 'llm' | 'storage';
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

/** 全局设置弹窗：Agent 与 Scoped Token 一键接入引导、LLM 决策路由配置与测通、实例与存储管理 */
export function GlobalSettingsModal({
  open,
  currentActor,
  spaces,
  onClose,
  onActorsChanged,
  onNotify,
}: GlobalSettingsModalProps) {
  const [tab, setTab] = useState<GlobalTab>('agents');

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
      onNotifyRef.current('error', err instanceof ApiClientError ? err.message : '加载 Agent 与 Token 失败');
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

  const prevOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;

    setLlmTestResult(null);
    setSelectedSpaceIds((prev) => {
      const valid = prev.filter((id) => spacesRef.current.some((s) => s.id === id));
      if (valid.length > 0) return valid;
      const first = spacesRef.current[0];
      return first ? [first.id] : [];
    });
    void loadAgentsAndTokens();
    void loadSettings();
  }, [open, loadAgentsAndTokens, loadSettings]);

  const tokenActorOptions: SelectOption<string>[] = useMemo(
    () => [
      {
        value: currentActor.id,
        label: `${currentActor.name}（本人 CLI）`,
        sublabel: `@${currentActor.handle}`,
        icon: <User size={12} style={{ color: 'var(--text-muted)' }} />,
      },
      ...agents.map((ag) => ({
        value: ag.id,
        label: `${currentActor.name} · ${ag.name}`,
        sublabel: `@${ag.handle}`,
        icon: <Bot size={12} style={{ color: 'var(--doing-color)' }} />,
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

  /** 保存实例与存储配置 */
  const handleSaveStorage = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const updated = await api.updateSettings({
        instance: {
          name: instanceName.trim() || 'CueDo',
          public_url: publicUrl.trim(),
        },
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
      onNotify('success', '实例与存储配置已保存');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '保存配置失败');
    } finally {
      setSavingSettings(false);
    }
  };

  const baseOrigin = (settings?.instance.public_url || window.location.origin).replace(/\/+$/, '');
  const spaceById = new Map(spaces.map((s) => [s.id, s]));
  const firstAllowedSpace =
    issuedResult?.token_info.allowed_space_ids?.[0]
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
    <Modal
      open={open}
      onClose={onClose}
      title="全局设置与 AI-Native 接入"
      subtitle="管理外部 Agent 凭证（空间白名单硬隔离）、无状态决策路由模型与自托管存储"
      maxWidthClass="max-w-3xl"
    >
      {/* 顶栏清爽 Tab */}
      <div
        className="flex items-center gap-1 px-5 pt-1.5 shrink-0"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        {(
          [
            { id: 'agents', label: 'Agent & Token 接入', icon: Bot },
            { id: 'llm', label: '决策路由模型 (LLM)', icon: Cpu },
            { id: 'storage', label: '实例与附件存储', icon: HardDrive },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-medium border-b-[1.5px] transition-colors cursor-pointer -mb-px"
              style={{
                borderColor: active ? 'var(--text-primary)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              <Icon size={13} strokeWidth={1.85} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="p-5 space-y-6">
        {/* ================= TAB 1: Agent & Scoped Token 一键接入 ================= */}
        {tab === 'agents' && (
          <>
            {/* 1. 新签发 Token 明文展示 + 三端一键接入精致代码框 */}
            {issuedResult && (
              <section
                className="rounded-2xl p-4 space-y-3.5 animate-fade-up"
                style={{
                  backgroundColor: 'var(--cue-bg)',
                  border: '1px solid var(--cue-border)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div
                      className="text-[12.5px] font-medium flex items-center gap-1.5"
                      style={{ color: 'var(--cue-color)' }}
                    >
                      <KeyRound size={13} />
                      Token「{issuedResult.token_info.name}」已签发（明文仅展示这一次）
                    </div>
                    <p className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      已自动生成 Claude Code、Antigravity 与 cuedo CLI 的即拷即用接入命令。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIssuedResult(null)}
                    className="text-[11.5px] underline cursor-pointer shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    我已保存，收起
                  </button>
                </div>

                {/* 明文 Token 拷贝条 */}
                <div
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <code
                    className="font-seq text-[12px] break-all select-all"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {issuedResult.plain_token}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy('plain-token', issuedResult.plain_token, '明文 Token 已复制')
                    }
                    className="cuedo-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] shrink-0"
                  >
                    {copiedKey === 'plain-token' ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedKey === 'plain-token' ? '已复制' : '复制 Token'}</span>
                  </button>
                </div>

                {/* 精致三端代码预览盒 */}
                <div
                  className="rounded-xl overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-code)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <div
                    className="flex items-center justify-between px-3 py-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div className="inline-flex items-center rounded-lg p-[2px]" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                      {(
                        [
                          { id: 'claude', label: 'Claude Code MCP' },
                          { id: 'antigravity', label: 'Antigravity MCP' },
                          { id: 'cli', label: 'cuedo CLI' },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setSnippetTab(st.id)}
                          className="rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-all"
                          style={{
                            backgroundColor: snippetTab === st.id ? 'var(--bg-surface)' : 'transparent',
                            color: snippetTab === st.id ? 'var(--text-primary)' : 'var(--text-muted)',
                            boxShadow: snippetTab === st.id ? 'var(--shadow-xs)' : 'none',
                          }}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const snippets = buildSnippets(issuedResult.plain_token);
                        void handleCopy(
                          `snip-${snippetTab}`,
                          snippets[snippetTab],
                          '接入配置片段已复制',
                        );
                      }}
                      className="cuedo-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
                    >
                      {copiedKey === `snip-${snippetTab}` ? (
                        <Check size={11} style={{ color: 'var(--done-color)' }} />
                      ) : (
                        <Copy size={11} />
                      )}
                      <span>{copiedKey === `snip-${snippetTab}` ? '已复制' : '一键复制'}</span>
                    </button>
                  </div>

                  <pre
                    className="m-0 p-3.5 text-[11.5px] font-seq overflow-x-auto leading-[1.65]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <code>{buildSnippets(issuedResult.plain_token)[snippetTab]}</code>
                  </pre>
                </div>
              </section>
            )}

            {/* 2. 创建归属自己的外部 Agent */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3
                  className="text-[12.5px] font-medium flex items-center gap-1.5"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <Bot size={14} style={{ color: 'var(--doing-color)' }} />
                  我的外部 Agent（Claude Code / Antigravity / Codex）
                </h3>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  创建后别忘了在对应「空间设置 → 成员」中拉入
                </span>
              </div>

              <form
                onSubmit={handleCreateAgent}
                className="rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="sm:col-span-3">
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                    @handle
                  </label>
                  <input
                    type="text"
                    required
                    value={agentHandle}
                    onChange={(e) => setAgentHandle(e.target.value.toLowerCase())}
                    placeholder="如 zed-cc"
                    className="cuedo-input w-full px-2.5 py-1.5 text-[12.5px] font-seq"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                    展示名称
                  </label>
                  <input
                    type="text"
                    required
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    placeholder="如 CC"
                    className="cuedo-input w-full px-2.5 py-1.5 text-[12.5px]"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                    说明（可选）
                  </label>
                  <input
                    type="text"
                    value={agentDesc}
                    onChange={(e) => setAgentDesc(e.target.value)}
                    placeholder="主仓研发 Claude Code"
                    className="cuedo-input w-full px-2.5 py-1.5 text-[12.5px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={creatingAgent}
                    className="cuedo-btn-primary w-full inline-flex items-center justify-center gap-1 px-3 py-1.5 text-[12px]"
                  >
                    <Plus size={12} />
                    <span>创建</span>
                  </button>
                </div>
              </form>

              {agents.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {agents.map((ag) => {
                    const isEditing = editingAgentId === ag.id;
                    return (
                      <div
                        key={ag.id}
                        className="rounded-xl px-3.5 py-2.5 text-[12px]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        {isEditing ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editAgentName}
                              onChange={(e) => setEditAgentName(e.target.value)}
                              placeholder="展示名称"
                              className="cuedo-input w-full px-2 py-1 text-[12px]"
                            />
                            <input
                              type="text"
                              value={editAgentDesc}
                              onChange={(e) => setEditAgentDesc(e.target.value)}
                              placeholder="简介（可选）"
                              className="cuedo-input w-full px-2 py-1 text-[12px]"
                            />
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingAgentId(null)}
                                className="rounded px-2 py-0.5 text-[11px] cursor-pointer"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveEditAgent(ag.id)}
                                className="cuedo-btn-primary px-2.5 py-0.5 text-[11px]"
                              >
                                保存
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                                  {currentActor.name} · {ag.name}
                                </span>
                                <span
                                  className="font-seq text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  @{ag.handle}
                                </span>
                              </div>
                              {ag.description && (
                                <div
                                  className="text-[11px] truncate mt-0.5"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {ag.description}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                title="编辑 Agent"
                                onClick={() => {
                                  setEditingAgentId(ag.id);
                                  setEditAgentName(ag.name);
                                  setEditAgentDesc(ag.description ?? '');
                                }}
                                className="rounded px-1.5 py-0.5 text-[11px] cursor-pointer"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                编辑
                              </button>
                              <button
                                type="button"
                                title="删除 Agent"
                                onClick={() => void handleDeleteAgent(ag)}
                                className="cuedo-icon-btn w-6 h-6"
                                style={{ color: 'var(--danger-color)' }}
                              >
                                <Trash2 size={12.5} />
                              </button>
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
              <h3
                className="text-[12.5px] font-medium flex items-center gap-1.5"
                style={{ color: 'var(--text-primary)' }}
              >
                <Terminal size={13.5} style={{ color: 'var(--text-secondary)' }} />
                签发 Scoped API Token（支持 Space 白名单硬隔离）
              </h3>

              <form
                onSubmit={handleIssueToken}
                className="rounded-xl p-4 space-y-3.5"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11.5px] mb-1" style={{ color: 'var(--text-muted)' }}>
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
                    <label className="block text-[11.5px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      Token 备注名
                    </label>
                    <input
                      type="text"
                      required
                      value={tokenName}
                      onChange={(e) => setTokenName(e.target.value)}
                      placeholder="例如 MacBook Pro Claude Code"
                      className="cuedo-input w-full px-2.5 py-1.5 text-[12.5px]"
                    />
                  </div>
                </div>

                {/* Space 白名单多选 */}
                <div className="space-y-2">
                  <CustomCheckbox
                    checked={restrictSpaces}
                    onChange={setRestrictSpaces}
                    label="限定允许访问的 Space 白名单（推荐，防止外部 Agent 越权）"
                  />

                  {restrictSpaces && (
                    <div className="flex flex-wrap gap-1.5 pt-1 pl-6">
                      {spaces.map((sp) => {
                        const checked = selectedSpaceIds.includes(sp.id);
                        return (
                          <button
                            key={sp.id}
                            type="button"
                            onClick={() => {
                              setSelectedSpaceIds((prev) =>
                                checked ? prev.filter((id) => id !== sp.id) : [...prev, sp.id],
                              );
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] cursor-pointer transition-colors"
                            style={{
                              backgroundColor: checked ? 'var(--accent-bg)' : 'var(--bg-surface)',
                              color: checked ? 'var(--accent-fg)' : 'var(--text-secondary)',
                              border: checked
                                ? '1px solid var(--accent-bg)'
                                : '1px solid var(--border-default)',
                            }}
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
                  <button
                    type="submit"
                    disabled={issuingToken}
                    className="cuedo-btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 text-[12px]"
                  >
                    <KeyRound size={12} />
                    <span>{issuingToken ? '签发中…' : '签发 Token 并生成接入命令'}</span>
                  </button>
                </div>
              </form>

              {/* 已有 Token 脱敏列表 */}
              {loadingAgents ? (
                <div className="py-4 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  加载 Token 列表…
                </div>
              ) : tokens.length === 0 ? (
                <div className="py-4 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  尚未签发任何 API Token。
                </div>
              ) : (
                <div className="space-y-2">
                  {tokens.map((tk) => (
                    <div
                      key={tk.id}
                      className="rounded-xl px-3.5 py-2.5 text-[12px] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            {tk.name}
                          </span>
                          <code
                            className="font-seq text-[11px] px-1.5 py-[1px] rounded"
                            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                          >
                            {tk.token_prefix}…
                          </code>
                          {tk.actor && (
                            <span className="font-seq text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              @{tk.actor.handle}
                            </span>
                          )}
                        </div>
                        <div
                          className="flex items-center gap-2 flex-wrap text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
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
                            最近使用：{tk.last_used_at ? formatRelativeTime(tk.last_used_at) : '尚未使用'}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleRevokeToken(tk.id)}
                        className="rounded-lg px-2.5 py-1 text-[11.5px] font-medium cursor-pointer shrink-0"
                        style={{
                          backgroundColor: 'var(--danger-bg)',
                          color: 'var(--danger-color)',
                        }}
                      >
                        吊销
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {/* ================= TAB 2: LLM 决策路由模型配置 ================= */}
        {tab === 'llm' && (
          <form onSubmit={handleSaveLlm} className="space-y-4">
            <div
              className="rounded-xl p-3.5 text-[12px] leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              CueDo 内置仅有一个<strong className="font-medium" style={{ color: 'var(--text-primary)' }}>极轻、无状态决策路由模型</strong>，用于将底部万能输入框的自然语言与多模态截图路由为 6 个正交动作。不配置 API Key 时自动走确定性规则降级，不阻断正常使用。
            </div>

            {loadingSettings && !settings ? (
              <div className="py-6 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                读取配置中…
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      className="flex items-center justify-between text-[12px] font-medium mb-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>Provider 协议</span>
                      {isEnvLocked('llm.provider') && (
                        <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--cue-color)' }}>
                          <Lock size={10} /> 环境变量锁定
                        </span>
                      )}
                    </label>
                    <CustomSelect
                      value={llmProvider}
                      options={LLM_PROVIDER_OPTIONS}
                      disabled={isEnvLocked('llm.provider')}
                      onChange={setLlmProvider}
                      ariaLabel="LLM Provider 协议"
                    />
                  </div>

                  <div>
                    <label
                      className="flex items-center justify-between text-[12px] font-medium mb-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>模型名称（Model）</span>
                      {isEnvLocked('llm.model') && (
                        <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--cue-color)' }}>
                          <Lock size={10} /> 环境变量锁定
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      disabled={isEnvLocked('llm.model')}
                      value={llmModel}
                      onChange={(e) => setLlmModel(e.target.value)}
                      placeholder="例如 gpt-4o-mini / claude-sonnet-4-20250514"
                      className="cuedo-input w-full px-3 py-1.5 text-[12.5px] font-seq"
                    />
                  </div>
                </div>

                <div>
                  <label
                    className="flex items-center justify-between text-[12px] font-medium mb-1"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>接口基址（Base URL）</span>
                    {isEnvLocked('llm.base_url') && (
                      <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--cue-color)' }}>
                        <Lock size={10} /> 环境变量锁定
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    disabled={isEnvLocked('llm.base_url')}
                    value={llmBaseUrl}
                    onChange={(e) => setLlmBaseUrl(e.target.value)}
                    placeholder="https://api.openai.com/v1"
                    className="cuedo-input w-full px-3 py-2 text-[12.5px] font-seq"
                  />
                </div>

                <div>
                  <label
                    className="flex items-center justify-between text-[12px] font-medium mb-1"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>
                      API Key{' '}
                      {settings?.llm.has_api_key && (
                        <span className="font-normal ml-1" style={{ color: 'var(--done-color)' }}>
                          （已配置，留空保持不变）
                        </span>
                      )}
                    </span>
                    {isEnvLocked('llm.api_key') && (
                      <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--cue-color)' }}>
                        <Lock size={10} /> 环境变量锁定
                      </span>
                    )}
                  </label>
                  <input
                    type="password"
                    disabled={isEnvLocked('llm.api_key')}
                    value={llmApiKey}
                    onChange={(e) => setLlmApiKey(e.target.value)}
                    placeholder={settings?.llm.has_api_key ? '••••••••（输入新 Key 将覆盖）' : 'sk-...'}
                    className="cuedo-input w-full px-3 py-2 text-[12.5px] font-seq"
                  />
                </div>

                {llmTestResult && (
                  <div
                    className="rounded-xl p-3 text-[12px] flex items-start gap-2.5"
                    style={{
                      backgroundColor: llmTestResult.ok ? 'var(--done-bg)' : 'var(--danger-bg)',
                      border: `1px solid ${llmTestResult.ok ? 'var(--done-border)' : 'var(--danger-border)'}`,
                      color: llmTestResult.ok ? 'var(--done-color)' : 'var(--danger-color)',
                    }}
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
                  <button
                    type="button"
                    disabled={testingLlm}
                    onClick={() => void handleTestLlm()}
                    className="cuedo-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px]"
                  >
                    {testingLlm && <Loader2 size={12} className="animate-spin" />}
                    <span>{testingLlm ? '正在探测…' : '测试连通性'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="cuedo-btn-primary px-4 py-2 text-[12px]"
                  >
                    {savingSettings ? '保存中…' : '保存模型配置'}
                  </button>
                </div>
              </>
            )}
          </form>
        )}

        {/* ================= TAB 3: 实例与附件存储 ================= */}
        {tab === 'storage' && (
          <form onSubmit={handleSaveStorage} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  实例名称
                </label>
                <input
                  type="text"
                  disabled={isEnvLocked('instance.name')}
                  value={instanceName}
                  onChange={(e) => setInstanceName(e.target.value)}
                  className="cuedo-input w-full px-3 py-2 text-[12.5px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  外部访问地址（Public URL）
                </label>
                <input
                  type="url"
                  disabled={isEnvLocked('instance.public_url')}
                  value={publicUrl}
                  onChange={(e) => setPublicUrl(e.target.value)}
                  placeholder={window.location.origin}
                  className="cuedo-input w-full px-3 py-2 text-[12.5px] font-seq"
                />
              </div>
            </div>

            <div className="pt-3 space-y-3" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <div>
                <label
                  className="flex items-center justify-between text-[12px] font-medium mb-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>附件存储驱动（BlobStore）</span>
                  {isEnvLocked('storage.driver') && (
                    <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--cue-color)' }}>
                      <Lock size={10} /> 环境变量锁定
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
                <div
                  className="rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="sm:col-span-2">
                    <label className="block text-[11.5px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      S3 Endpoint
                    </label>
                    <input
                      type="text"
                      disabled={isEnvLocked('storage.s3_endpoint')}
                      value={s3Endpoint}
                      onChange={(e) => setS3Endpoint(e.target.value)}
                      placeholder="https://<account>.r2.cloudflarestorage.com"
                      className="cuedo-input w-full px-2.5 py-1.5 text-[12.5px] font-seq"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      Bucket
                    </label>
                    <input
                      type="text"
                      disabled={isEnvLocked('storage.s3_bucket')}
                      value={s3Bucket}
                      onChange={(e) => setS3Bucket(e.target.value)}
                      placeholder="cuedo-blobs"
                      className="cuedo-input w-full px-2.5 py-1.5 text-[12.5px] font-seq"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      Region
                    </label>
                    <input
                      type="text"
                      disabled={isEnvLocked('storage.s3_region')}
                      value={s3Region}
                      onChange={(e) => setS3Region(e.target.value)}
                      placeholder="auto"
                      className="cuedo-input w-full px-2.5 py-1.5 text-[12.5px] font-seq"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      Access Key ID {settings?.storage.has_s3_credentials ? '（已配置）' : ''}
                    </label>
                    <input
                      type="password"
                      disabled={isEnvLocked('storage.s3_access_key_id')}
                      value={s3AccessKey}
                      onChange={(e) => setS3AccessKey(e.target.value)}
                      placeholder="留空保持不变"
                      className="cuedo-input w-full px-2.5 py-1.5 text-[12.5px] font-seq"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      Secret Access Key {settings?.storage.has_s3_credentials ? '（已配置）' : ''}
                    </label>
                    <input
                      type="password"
                      disabled={isEnvLocked('storage.s3_secret_access_key')}
                      value={s3SecretKey}
                      onChange={(e) => setS3SecretKey(e.target.value)}
                      placeholder="留空保持不变"
                      className="cuedo-input w-full px-2.5 py-1.5 text-[12.5px] font-seq"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="cuedo-btn-primary px-4 py-2 text-[12px]"
              >
                {savingSettings ? '保存中…' : '保存实例与存储配置'}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
