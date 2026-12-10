import { clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Aya's own sizes (style.css) merge like Tailwind's, so `h-row` replaces a component's `h-9`.
const twMerge = extendTailwindMerge({ extend: { theme: { spacing: ['row', 'header', 'status', 'gap', 'corner', 'edge'], text: ['ui', 'ui-sm'], radius: ['area', 'widget'] } } });
export const cn = (...inputs) => twMerge(clsx(inputs));
