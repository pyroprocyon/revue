import type { ReactNode } from 'react';

export const cardDetailLabel = {
  explanation: 'Explanation',
  tip: 'Tip to remember',
  source: 'Source',
};

export function CardDetailContent({
  title,
  children,
  reading = false,
}: Readonly<{ title: string; children: ReactNode; reading?: boolean }>) {
  const Title = reading ? 'h3' : 'dt';
  const Text = reading ? 'p' : 'dd';
  return (
    <>
      <Title className="text-label font-bold">{title}</Title>
      <Text className={`${reading ? 'mt-1' : 'mt-0.5 text-label text-muted'} whitespace-pre-wrap wrap-anywhere`}>
        {children}
      </Text>
    </>
  );
}
