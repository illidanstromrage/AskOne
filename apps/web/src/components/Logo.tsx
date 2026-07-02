interface Props {
  size?: number;
  color?: string;
}

export const Logo = (props: Props) => {
  const { size = 30 } = props;
  return (
    <img
      src="/images/askone-icon.png"
      alt="AskOne"
      width={size}
      height={size}
      style={{ display: 'block', width: size, height: size }}
    />
  );
};
