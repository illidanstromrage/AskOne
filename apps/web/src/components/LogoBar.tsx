import { Logo } from '@/components/Logo';

export default function LogoBar() {
  return (
    <div className="d-flex align-center" aria-label="AskOne">
      <Logo size={28} />
      <span
        style={{
          color: 'var(--askone-text-primary)',
          fontSize: 18,
          fontWeight: 800,
          marginLeft: 8,
          letterSpacing: 0,
        }}
      >
        AskOne
      </span>
    </div>
  );
}
