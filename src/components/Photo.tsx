import Image from "next/image";

/**
 * Une photographie de l'artisan, dans son cadre.
 *
 * Le cadre est toujours en 4:5. Les premières photos l'étaient aussi ; celles
 * du 1er décembre 2026 (`nivex-styve-materiel`, en 3:2, et
 * `nivex-styve-portrait`, en 2:3) ne le sont pas : `object-cover` les
 * recadre, et la page donne leurs vraies dimensions et une position
 * (`className`, `object-[…]`) qui garde le visage dans le cadre. Le
 * chargement est différé par défaut — aucune de ces photos ne se trouve au
 * premier écran.
 */
export function Photo({
  src, alt, sizes, width = 1160, height = 1450, className = "", frameClassName = "",
}: {
  src: string;
  alt: string;
  sizes: string;
  width?: number;
  height?: number;
  className?: string;
  frameClassName?: string;
}) {
  return (
    <figure className={`overflow-hidden border border-gold-300/50 bg-linen-200 ${frameClassName}`}>
      <Image
        src={src}
        alt={alt}
        width={width}
        height={height}
        sizes={sizes}
        className={`aspect-[4/5] w-full object-cover ${className}`}
      />
    </figure>
  );
}
