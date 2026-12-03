import Image from "next/image";
import Link from "next/link";

export function Brand({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`brand ${className}`} aria-label="MRI One home">
      <Image className="brand-symbol" src="/brand/mri-one-mark.svg" alt="" width={42} height={29} unoptimized />
      <span>MRI <span className="brand-one">One</span></span>
    </Link>
  );
}
