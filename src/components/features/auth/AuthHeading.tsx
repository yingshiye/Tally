export function AuthHeading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="text-center">
      <h1 className="text-balance text-4xl font-semibold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[52px]">
        {title}
      </h1>
      {subtitle && (
        <p className="mt-3.5 text-balance text-base text-muted-foreground sm:text-[17px]">
          {subtitle}
        </p>
      )}
    </div>
  );
}

/** Heading above a narrow form column, shared by every auth screen. */
export function AuthScreen({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex w-full max-w-xl flex-col gap-9">
      <AuthHeading title={title} subtitle={subtitle} />
      {children && (
        <div className="mx-auto flex w-full max-w-[380px] flex-col gap-4">
          {children}
        </div>
      )}
    </div>
  );
}
