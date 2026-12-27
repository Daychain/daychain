/** Daychain's own mark: a D around a star. The shapes are those of brand/mark-small.svg. */
export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg className="brand-mark" viewBox="60 56 400 400" width={`${size / 16}rem`} height={`${size / 16}rem`} aria-hidden="true">
      <path d="M144 92H248A164 164 0 0 1 248 420H144A40 40 0 0 1 104 380V132A40 40 0 0 1 144 92Z" fill="none" stroke="currentColor" strokeWidth="60" />
      <path className="brand-star" d="M254 124Q272.7 237.3 386 256Q272.7 274.7 254 388Q235.3 274.7 122 256Q235.3 237.3 254 124Z" />
    </svg>
  )
}
