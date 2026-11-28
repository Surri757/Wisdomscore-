import { useMemo } from 'react';
import {
  GUITAR_STANDARD,
  fretToPitchClass,
  positionKey,
  type FretPosition,
  type Tuning,
} from '../theory/notes';
import { INK, PAPER, SEAL, WOOD } from './colors';

export interface FretboardMarker extends FretPosition {
  /** 圆点内文字（手指号/音名/度数） */
  label?: string;
  /** seal=主题红（默认），wood=次要高亮，outline=空心（如答案提示） */
  variant?: 'seal' | 'wood' | 'outline';
}

interface FretboardProps {
  tuning?: Tuning;
  /** 显示的品位数（不含 0 品），默认 12 */
  maxFret?: number;
  markers?: FretboardMarker[];
  /** 点击某弦某品（fret 0 = 空弦，点在弦枕左侧） */
  onCellClick?: (pos: FretPosition) => void;
  /** 是否在每个位置显示音名小字 */
  showNoteNames?: boolean;
  /** 错误热力：positionKey → 次数，红色晕染 */
  heat?: Record<string, number>;
  disabled?: boolean;
  className?: string;
}

/**
 * 自绘 SVG 交互指板（横向：上行 = 1 弦高音，下行 = 6 弦低音）。
 * stringIndex 0 = 最粗弦（显示在最下行）。
 */
export default function Fretboard({
  tuning = GUITAR_STANDARD,
  maxFret = 12,
  markers = [],
  onCellClick,
  showNoteNames = false,
  heat,
  disabled = false,
  className,
}: FretboardProps) {
  const stringCount = tuning.strings.length;

  const geom = useMemo(() => {
    const fretW = 52;
    const stringGap = 34;
    const leftPad = 54; // 弦名 + 空弦/闷音标记 + 空弦点击区
    const topPad = 24;
    const rightPad = 16;
    const bottomPad = 26; // 品位数字
    const width = leftPad + maxFret * fretW + rightPad;
    const height = topPad + (stringCount - 1) * stringGap + bottomPad;
    return { fretW, stringGap, leftPad, topPad, rightPad, bottomPad, width, height };
  }, [maxFret, stringCount]);

  const { fretW, stringGap, leftPad, topPad, width, height } = geom;

  /** stringIndex（0=最粗）→ 屏幕 y（最粗弦在最下行） */
  const yOf = (stringIndex: number) =>
    topPad + (stringCount - 1 - stringIndex) * stringGap;
  /** fret（0=空弦）→ 点击圆心 x；空弦在弦枕左侧 */
  const xOf = (fret: number) =>
    fret === 0 ? leftPad - 24 : leftPad + (fret - 0.5) * fretW;

  const markerMap = useMemo(() => {
    const m = new Map<string, FretboardMarker>();
    for (const mk of markers) m.set(positionKey(mk), mk);
    return m;
  }, [markers]);

  const maxHeat = useMemo(
    () => Math.max(1, ...Object.values(heat ?? {})),
    [heat],
  );

  const inlays = [3, 5, 7, 9, 15, 17, 19, 21].filter((f) => f <= maxFret);
  const doubleInlays = [12, 24].filter((f) => f <= maxFret);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className ?? 'w-full h-auto'}
      role="group"
      aria-label="吉他指板"
    >
      {/* 指板底色 */}
      <rect
        x={leftPad}
        y={topPad - stringGap / 2}
        width={maxFret * fretW}
        height={(stringCount - 1) * stringGap + stringGap}
        fill={PAPER[100]}
        stroke={INK[200]}
        rx={4}
      />

      {/* 镶嵌品记 */}
      {inlays.map((f) => (
        <circle
          key={f}
          cx={xOf(f)}
          cy={topPad + ((stringCount - 1) * stringGap) / 2}
          r={5}
          fill={INK[200]}
        />
      ))}
      {doubleInlays.map((f) => (
        <g key={f}>
          <circle
            cx={xOf(f)}
            cy={topPad + ((stringCount - 1) * stringGap) / 2 - stringGap / 2.6}
            r={5}
            fill={INK[200]}
          />
          <circle
            cx={xOf(f)}
            cy={topPad + ((stringCount - 1) * stringGap) / 2 + stringGap / 2.6}
            r={5}
            fill={INK[200]}
          />
        </g>
      ))}

      {/* 品丝（fret 0 = 弦枕，加粗） */}
      {Array.from({ length: maxFret + 1 }, (_, f) => (
        <line
          key={f}
          x1={leftPad + f * fretW}
          y1={topPad - stringGap / 2}
          x2={leftPad + f * fretW}
          y2={topPad + (stringCount - 1) * stringGap + stringGap / 2}
          stroke={f === 0 ? INK[800] : INK[300]}
          strokeWidth={f === 0 ? 5 : 1.5}
        />
      ))}

      {/* 琴弦 */}
      {tuning.strings.map((_, stringIndex) => (
        <line
          key={stringIndex}
          x1={leftPad}
          y1={yOf(stringIndex)}
          x2={leftPad + maxFret * fretW}
          y2={yOf(stringIndex)}
          stroke={INK[500]}
          strokeWidth={1 + (stringCount - 1 - stringIndex) * 0.35 + 0.6}
        />
      ))}

      {/* 弦名（左侧） */}
      {tuning.strings.map((open, stringIndex) => (
        <text
          key={`name-${stringIndex}`}
          x={4}
          y={yOf(stringIndex) + 3.5}
          fontSize={10}
          fill={INK[400]}
          fontFamily="monospace"
        >
          {open.replace(/\d+$/, '')}
        </text>
      ))}

      {/* 品位数字（底部） */}
      {Array.from({ length: maxFret }, (_, i) => i + 1).map((f) => (
        <text
          key={`fret-${f}`}
          x={xOf(f)}
          y={height - 8}
          fontSize={10}
          fill={INK[400]}
          textAnchor="middle"
          fontFamily="monospace"
        >
          {f}
        </text>
      ))}

      {/* 音名提示 */}
      {showNoteNames &&
        tuning.strings.map((_, stringIndex) =>
          Array.from({ length: maxFret + 1 }, (_, fret) => (
            <text
              key={`nn-${stringIndex}-${fret}`}
              x={xOf(fret)}
              y={yOf(stringIndex) + 3.5}
              fontSize={10}
              fill={INK[400]}
              opacity={0.75}
              textAnchor="middle"
              pointerEvents="none"
            >
              {fretToPitchClass(tuning, { stringIndex, fret })}
            </text>
          )),
        )}

      {/* 错误热力 */}
      {heat &&
        Object.entries(heat).map(([key, count]) => {
          const [s, f] = key.split(':').map(Number);
          return (
            <circle
              key={`heat-${key}`}
              cx={xOf(f)}
              cy={yOf(s)}
              r={14}
              fill={SEAL[500]}
              opacity={0.12 + 0.3 * (count / maxHeat)}
              pointerEvents="none"
            />
          );
        })}

      {/* 标记点 */}
      {[...markerMap.values()].map((mk) => {
        const x = xOf(mk.fret);
        const y = yOf(mk.stringIndex);
        if (mk.variant === 'outline') {
          return (
            <g key={positionKey(mk)} pointerEvents="none">
              <circle cx={x} cy={y} r={12} fill="none" stroke={SEAL[600]} strokeWidth={2} strokeDasharray="3 2" />
              {mk.label && (
                <text x={x} y={y + 3.5} fontSize={10} fill={SEAL[600]} textAnchor="middle">
                  {mk.label}
                </text>
              )}
            </g>
          );
        }
        const fill = mk.variant === 'wood' ? WOOD[600] : SEAL[600];
        return (
          <g key={positionKey(mk)} pointerEvents="none">
            <circle cx={x} cy={y} r={12} fill={fill} stroke={PAPER[50]} strokeWidth={1.5} />
            {mk.label && (
              <text x={x} y={y + 4} fontSize={11} fill={PAPER[50]} textAnchor="middle" fontWeight={600}>
                {mk.label}
              </text>
            )}
          </g>
        );
      })}

      {/* 点击热区（最上层） */}
      {onCellClick &&
        !disabled &&
        tuning.strings.map((_, stringIndex) =>
          Array.from({ length: maxFret + 1 }, (_, fret) => (
            <circle
              key={`hit-${stringIndex}-${fret}`}
              cx={xOf(fret)}
              cy={yOf(stringIndex)}
              r={fret === 0 ? 12 : 15}
              fill="transparent"
              className="cursor-pointer hover:fill-ink-700/10"
              onClick={() => onCellClick({ stringIndex, fret })}
            >
              <title>
                {`${stringCount - stringIndex} 弦 ${fret === 0 ? '空弦' : `${fret} 品`}（${fretToPitchClass(tuning, { stringIndex, fret })}）`}
              </title>
            </circle>
          )),
        )}
    </svg>
  );
}
