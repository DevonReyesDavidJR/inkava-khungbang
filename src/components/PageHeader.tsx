import type { ComponentProps, ReactNode } from 'react';
import { FeatureIcon } from './FeatureIcon';

/** Tiêu đề trang dùng chung: icon + tên trang (trùng tên menu) + dòng phụ ngắn, nút hành động bên phải. */
export function PageHeader({
  icon,
  title,
  meta,
  children,
}: {
  icon: ComponentProps<typeof FeatureIcon>['name'];
  title: string;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="flex min-w-0 items-center gap-3">
        <FeatureIcon name={icon} />
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-ink-charcoal sm:text-2xl">{title}</h1>
          {meta && <p className="mt-0.5 text-sm tabular-nums text-ink-muted">{meta}</p>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
