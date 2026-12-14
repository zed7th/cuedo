import { Check } from 'lucide-react';
import { CueIcon, DoingIcon, TodoIcon } from '@/components/ui/WorkspaceIcons';

/** 登录和空状态共用的任务列插图。 */
export function LayersArtwork() {
  return (
    <svg viewBox="0 0 420 220" fill="none" aria-hidden="true">
      <g transform="rotate(-6 210 110)">
        <rect
          x="104"
          y="26"
          width="238"
          height="152"
          rx="14"
          fill="var(--surface-view-selected)"
          stroke="var(--control-border)"
        />
        <rect
          x="82"
          y="38"
          width="238"
          height="152"
          rx="14"
          fill="var(--surface-card)"
          stroke="var(--control-border)"
        />
        <g strokeLinecap="round" strokeWidth="7">
          <path d="M108 61h50" stroke="var(--accent-bg)" />
          <path d="M136 95h91m-91 32h67m-67 32h105" stroke="var(--control-border)" />
          <path d="M265 95h26m-26 32h26m-26 32h26" stroke="var(--surface-hover)" />
        </g>
        <path d="M83 76h236" stroke="var(--border-subtle)" />
        <TodoIcon x={103} y={86} size={18} color="var(--todo-color)" />
        <DoingIcon x={103} y={118} size={18} color="var(--doing-color)" />
        <CueIcon x={103} y={150} size={18} color="var(--cue-dot)" />
      </g>
      <circle
        cx="312"
        cy="54"
        r="28"
        fill="var(--accent-bg)"
        stroke="var(--surface-card)"
        strokeWidth="5"
      />
      <Check x={299} y={41} size={26} strokeWidth={3} color="var(--accent-fg)" />
    </svg>
  );
}
