export function TextareaMirror({
  text,
  className,
  generated = false,
}: Readonly<{ text: string; className: string; generated?: boolean }>) {
  const content = `${text}\u200b`;
  if (generated) return <span aria-hidden="true" data-text={content} className={className} />;
  return (
    <div aria-hidden="true" className={className}>
      {content}
    </div>
  );
}
