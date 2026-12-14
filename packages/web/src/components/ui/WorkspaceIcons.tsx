import type { ComponentProps, ReactNode } from 'react';

type IconProps = ComponentProps<'svg'> & { size?: number };

/** 工作区图标共用 20 单位网格、圆角端点和描边。图标按钮由外层按钮提供名称。 */
function glyph(name: string, shapes: ReactNode) {
  function Glyph({ size = 16, ...props }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.55}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={props['aria-label'] ? undefined : true}
        role={props['aria-label'] ? 'img' : undefined}
        {...props}
      >
        {shapes}
      </svg>
    );
  }
  Glyph.displayName = name;
  return Glyph;
}

export const ProjectIcon = glyph(
  'ProjectIcon',
  <path d="M2.25 6V5.2a2 2 0 0 1 2-2h3.1c.65 0 1.05.22 1.48.72L10 5.3h5.75a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H4.25a2 2 0 0 1-2-2V6Zm.25 2.35h15" />,
);
export const PrivateIcon = glyph(
  'PrivateIcon',
  <>
    <rect x="3.65" y="8" width="12.7" height="9.35" rx="2.45" />
    <path d="M6.25 8V6a3.75 3.75 0 1 1 7.5 0v2M10 12v1.55" />
  </>,
);
export const MyTasksIcon = glyph(
  'MyTasksIcon',
  <>
    <path d="M2.25 11.5 4.1 4.9a2 2 0 0 1 1.93-1.46h7.94a2 2 0 0 1 1.93 1.46l1.85 6.6v3a2 2 0 0 1-2 2H4.25a2 2 0 0 1-2-2z" />
    <path d="M2.6 11.5h4.55a3.05 3.05 0 0 0 5.7 0h4.55" />
  </>,
);
export const NavigationIcon = glyph(
  'NavigationIcon',
  <>
    <rect x="2.25" y="3" width="15.5" height="14" rx="2.5" />
    <path d="M7.5 3.5v13" />
  </>,
);
export const ListViewIcon = glyph(
  'ListViewIcon',
  <>
    <path d="M7.75 4.75h9M7.75 10h9m-9 5.25h9" />
    <path d="M3.5 4.75h.25M3.5 10h.25m-.25 5.25h.25" strokeWidth="2.3" />
  </>,
);
export const BoardViewIcon = glyph(
  'BoardViewIcon',
  <>
    <rect x="2.25" y="3.25" width="6.1" height="13.5" rx="1.65" />
    <rect x="11.65" y="3.25" width="6.1" height="9.5" rx="1.65" />
  </>,
);
export const GroupIcon = glyph(
  'GroupIcon',
  <>
    <rect x="2.5" y="3" width="15" height="5.3" rx="1.5" />
    <rect x="2.5" y="11.7" width="15" height="5.3" rx="1.5" />
  </>,
);
export const FilterIcon = glyph('FilterIcon', <path d="M2.5 5h15M5 10h10m-7.25 5h4.5" />);
export const SearchIcon = glyph(
  'SearchIcon',
  <>
    <circle cx="8.75" cy="8.75" r="6" />
    <path d="m13.25 13.25 4.1 4.1" />
  </>,
);
export const SettingsIcon = glyph(
  'SettingsIcon',
  <>
    <path d="M2.4 6.2h2.85m4.5 0h7.85M2.4 13.8h7.85m4.5 0h2.85" />
    <circle cx="7.5" cy="6.2" r="2.25" />
    <circle cx="12.5" cy="13.8" r="2.25" />
  </>,
);
export const AddIcon = glyph('AddIcon', <path d="M10 3.4v13.2M3.4 10h13.2" strokeWidth="1.8" />);
export const SendIcon = glyph('SendIcon', <path d="M10 16.8V3.2m-6 6 6-6 6 6" strokeWidth="1.8" />);
export const AttachmentIcon = glyph(
  'AttachmentIcon',
  <path
    d="m15.5 9-6.9 6.9a3.8 3.8 0 0 1-5.38-5.38l7.5-7.5a2.65 2.65 0 0 1 3.75 3.75l-7.35 7.35a1.5 1.5 0 0 1-2.12-2.12l6.3-6.3"
    transform="translate(1 .4)"
  />,
);
export const DateIcon = glyph(
  'DateIcon',
  <>
    <rect x="2.6" y="4" width="14.8" height="13.25" rx="2.6" />
    <path d="M6.4 2.25v3.2m7.2-3.2v3.2M3 8.5h14" />
  </>,
);
export const AgentIcon = glyph(
  'AgentIcon',
  <>
    <rect x="2.3" y="5.7" width="15.4" height="10.8" rx="4" />
    <path d="M10 5.5V3m-1.5 0h3M7 10.2v1.7m6-1.7v1.7" />
  </>,
);

export const TodoIcon = glyph('TodoIcon', <circle cx="10" cy="10" r="7.6" />);
export const DoingIcon = glyph(
  'DoingIcon',
  <>
    <circle cx="10" cy="10" r="7.6" />
    <path d="M10 5a5 5 0 0 1 0 10Z" fill="currentColor" stroke="none" />
  </>,
);
/** 开口圆环和右上提示点沿用品牌轮廓，验收通过后才出现完成勾。 */
export const CueIcon = glyph(
  'CueIcon',
  <>
    <path d="M11.6 2.58A7.6 7.6 0 1 0 17.42 8.4" strokeWidth="2" />
    <circle cx="15.6" cy="4.4" r="2.8" fill="var(--cue-dot)" stroke="none" />
  </>,
);
export const DoneIcon = glyph(
  'DoneIcon',
  <>
    <circle cx="10" cy="10" r="8.4" fill="currentColor" stroke="none" />
    <path d="m6.2 10.2 2.55 2.55 5.2-5.4" stroke="var(--surface-card)" strokeWidth="1.9" />
  </>,
);
export const CanceledIcon = glyph(
  'CanceledIcon',
  <>
    <circle cx="10" cy="10" r="7.6" />
    <path d="m4.8 15.2 10.4-10.4" />
  </>,
);
export const TableViewIcon = glyph(
  'TableViewIcon',
  <>
    <rect x="2.1" y="3" width="15.8" height="14" rx="2.1" />
    <path d="M2.6 7.6h14.8M2.6 12.3h14.8M8 8v8.5" />
  </>,
);
