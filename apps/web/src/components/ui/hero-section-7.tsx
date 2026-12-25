import React from 'react';
import { cn } from '@/lib/utils';

/**
 * @typedef FloatingImageProps
 * @property {string} src - The source URL for the image.
 * @property {string} alt - The alt text for the image for accessibility.
 * @property {string} className - Tailwind CSS classes for positioning, sizing, and animation.
 */
export interface FloatingImageProps {
  src: string;
  alt: string;
  className: string;
}

/**
 * @typedef FloatingFoodHeroProps
 * @property {string} title - The main heading text.
 * @property {string} description - The paragraph text below the heading.
 * @property {FloatingImageProps[]} images - An array of image objects to be displayed.
 * @property {string} [className] - Optional additional classes for the section container.
 * @property {React.ReactNode} [eyebrow] - Optional small badge/eyebrow above the heading.
 * @property {React.ReactNode} [children] - Optional CTAs or extra content below the description.
 */
export interface FloatingFoodHeroProps {
  title: string;
  description: string;
  images: FloatingImageProps[];
  className?: string;
  eyebrow?: React.ReactNode;
  children?: React.ReactNode;
}

/**
 * Decorative SVG swirl lines tinted softly with the project's Saffron theme.
 */
const Swirls = () => (
  <>
    <svg
      className="absolute top-0 left-0 -translate-x-1/3 -translate-y-1/3 text-accent-foreground/10 dark:text-primary/15"
      width="600"
      height="600"
      viewBox="0 0 600 600"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M515.266 181.33C377.943 51.564 128.537 136.256 50.8123 293.565C-26.9127 450.874 125.728 600 125.728 600"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
    <svg
      className="absolute bottom-0 right-0 translate-x-1/4 translate-y-1/4 text-accent-foreground/10 dark:text-primary/15"
      width="700"
      height="700"
      viewBox="0 0 700 700"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M26.8838 528.274C193.934 689.816 480.051 637.218 594.397 451.983C708.742 266.748 543.953 2.22235 543.953 2.22235"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  </>
);

/**
 * Responsive animated hero section with floating food photography.
 */
export function FloatingFoodHero({
  title,
  description,
  images,
  className,
  eyebrow,
  children,
}: FloatingFoodHeroProps) {
  return (
    <section
      className={cn(
        'relative w-full min-h-[70vh] lg:min-h-[82vh] flex items-center justify-center overflow-hidden bg-background py-20 md:py-28',
        className,
      )}
    >
      <div className="absolute inset-0 z-0 pointer-events-none">
        <Swirls />
      </div>

      {/* Render floating images */}
      <div className="absolute inset-0 z-10 pointer-events-none">
        {images.map((image, index) => (
          <img
            key={index}
            src={image.src}
            alt={image.alt}
            loading="eager"
            className={cn('absolute object-contain select-none', image.className)}
            style={{ animationDelay: `${index * 300}ms` }}
          />
        ))}
      </div>

      {/* Text Content */}
      <div className="relative z-20 mx-auto px-4 text-center max-w-2xl">
        {eyebrow && <div className="mb-5 flex justify-center">{eyebrow}</div>}
        <h1 className="font-display text-4xl font-bold tracking-tight text-brand sm:text-5xl md:text-6xl leading-[1.06] text-balance">
          {title}
        </h1>
        <p className="mt-5 text-base sm:text-lg leading-relaxed text-muted-foreground max-w-xl mx-auto">
          {description}
        </p>
        {children && <div className="mt-8 flex flex-col items-center gap-4">{children}</div>}
      </div>
    </section>
  );
}
