const iconSources = {
  dashboard: '/assets/icons/dashboard.png',
  inspection: '/assets/icons/inspection.png',
  schedule: '/assets/icons/schedule.png',
  week: '/assets/icons/schedule.png',
  disposal: '/assets/frame-recovery.png',
  reports: '/assets/icons/reports.png',
  api: '/assets/icons/api.png',
  production: '/assets/icons/production.png',
  frames: '/assets/icons/frames.png',
  samples: '/assets/icons/samples.png',
  accounts: '/assets/icons/accounts.png',
};

const sizes = {
  heading: 'h-10 w-10 border border-ink-border p-1 sm:h-14 sm:w-14',
  section: 'h-7 w-7',
  navigation: 'h-5 w-5',
};

export function FeatureIcon({
  name,
  size = 'heading',
}: {
  name: keyof typeof iconSources;
  size?: keyof typeof sizes;
}) {
  return <img src={iconSources[name]} alt="" className={`shrink-0 rounded-lg bg-white object-contain ${sizes[size]}`} />;
}
