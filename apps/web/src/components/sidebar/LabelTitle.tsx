interface LabelTitleProps {
  title: React.ReactNode;
  tooltip?: string;
  appendIcon?: React.ReactNode | null;
}

export default function LabelTitle({
  title,
  tooltip,
  appendIcon = null,
}: LabelTitleProps) {
  return (
    <>
      <span className="adm-treeTitle__title" title={tooltip}>
        {title}
      </span>
      {appendIcon && <span className="adm-actionIcon">{appendIcon}</span>}
    </>
  );
}
