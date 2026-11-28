import { useEffect, useRef } from 'react';
import { SVGuitarChord } from 'svguitar';
import type { ChordPosition } from '../theory/chords';
import { INK, PAPER, SEAL } from './colors';

interface ChordDiagramProps {
  /** chords-db 把位：frets 索引 0 = 最粗弦（6 弦），-1 闷音 */
  position: ChordPosition;
  title?: string;
  /** 图宽度 px，默认 120 */
  width?: number;
}

/**
 * svguitar 封装。svguitar 弦号约定：1 = 高音弦（图中最右），与 chords-db
 * 的 frets[0] = 最粗弦相反，这里做转换。空弦 = 0，闷音 = 'x'。
 */
export default function ChordDiagram({ position, title, width = 120 }: ChordDiagramProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.innerHTML = '';
    const stringCount = position.frets.length;

    const fingers: [number, number | 0 | 'x', string?][] = [];
    position.frets.forEach((fret, i) => {
      const svgString = stringCount - i;
      const finger = position.fingers?.[i] ?? 0;
      if (fret < 0) {
        fingers.push([svgString, 'x']);
      } else {
        fingers.push([svgString, fret as number | 0, finger > 0 ? String(finger) : undefined]);
      }
    });

    const barres = (position.barres ?? [])
      .map((fret) => {
        const covered = position.frets
          .map((f, i) => ({ f, s: stringCount - i }))
          .filter(({ f }) => f === fret)
          .map(({ s }) => s);
        if (covered.length < 2) return null;
        return { fromString: Math.min(...covered), toString: Math.max(...covered), fret };
      })
      .filter((b): b is NonNullable<typeof b> => b !== null);

    new SVGuitarChord(el)
      .configure({
        strings: stringCount,
        frets: 5,
        color: INK[700],
        fretColor: INK[400],
        stringColor: INK[300],
        fingerColor: SEAL[600],
        fingerTextColor: PAPER[50],
        fingerTextSize: 16,
        barreChordStrokeWidth: 0,
        titleColor: INK[800],
        titleFontSize: 22,
        fretLabelColor: INK[400],
        fretLabelFontSize: 18,
        backgroundColor: 'transparent',
        fontFamily: 'inherit',
      })
      .chord({
        fingers,
        barres,
        position: position.baseFret > 1 ? position.baseFret : undefined,
        title,
      })
      .draw();

    const svg = el.querySelector('svg');
    if (svg) {
      svg.style.width = '100%';
      svg.style.height = 'auto';
    }
  }, [position, title]);

  return <div ref={containerRef} style={{ width }} className="select-none" />;
}
