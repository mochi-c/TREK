export const guideButton = (mobile: boolean) => mobile
  ? 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-m-act px-4 py-2 text-control font-semibold text-m-actfg disabled:opacity-50'
  : 'inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-accent px-3 py-2 text-body font-medium text-accent-text disabled:opacity-50';
