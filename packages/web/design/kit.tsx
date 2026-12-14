import { createContext, useContext, type ReactElement, type ReactNode } from 'react';
import type { ToastMessage } from '@/components/ui/Toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { ArrowUpRight } from 'lucide-react';

type Notify = (text: string, tone?: ToastMessage['tone']) => void;
export const Notice = createContext<Notify>(() => {});
export const Specs = createContext(false);

export function useCopy() {
  const notify = useContext(Notice);
  return async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify('已复制 ' + value);
    } catch {
      window.prompt('请手动复制', value);
    }
  };
}

export function Hint({ children, text }: { children: ReactElement; text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

export function Panel({
  title,
  name,
  children,
  meta,
  to,
  wide = false,
  extra,
}: {
  title: string;
  name?: string;
  children: ReactNode;
  meta?: string;
  to?: string;
  wide?: boolean;
  extra?: ReactNode;
}) {
  const show = useContext(Specs);
  return (
    <section className={'panel' + (wide ? ' wide' : '')}>
      <div className="line panel-heading">
        <div className="row">
          <h3>{title}</h3>
          {name && <span className="note">{name}</span>}
        </div>
        {extra}
        {to && (
          <Button asChild variant="ghost" size="icon-sm">
            <a href={'#' + to} aria-label={'查看' + title}>
              <ArrowUpRight size={17} />
            </a>
          </Button>
        )}
      </div>
      {children}
      {show && meta && <div className="spec">{meta}</div>}
    </section>
  );
}
