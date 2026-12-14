import mark from '../../assets/cuedo.svg';

/** 图标与字标共用，外层已有 CueDo 文本时图标不重复朗读。 */
export function Brand({ compact = false }: { compact?: boolean } = {}) {
  const size = compact ? 24 : 32;
  return (
    <span
      className={
        'inline-flex items-center gap-2 font-semibold tracking-[-.04em] text-[var(--text-primary)] ' +
        (compact ? 'text-lg' : 'text-xl sm:text-[23px]')
      }
    >
      <img src={mark} alt="" width={size} height={size} className="shrink-0" />
      CueDo
    </span>
  );
}
