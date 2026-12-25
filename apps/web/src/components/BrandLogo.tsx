import { cn } from '@/lib/utils';

interface BrandLogoProps {
  /** Pixel height/width of the square logo mark (default 30px). */
  size?: number;
  className?: string;
}

/** Official Twiggy Genie transparent saffron lamp-cloche mark. */
export function BrandLogo({ size = 30, className }: BrandLogoProps) {
  return (
    <img
      src="/logo.png"
      alt="Twiggy Genie"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={cn('object-contain shrink-0 select-none', className)}
    />
  );
}
