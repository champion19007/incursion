/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The pictures of pages with nothing to show, drawn from blocks seen from a corner: x runs to the lower
// right, y to the lower left, z up. The lines take the text colour and the faces the theme's surfaces,
// so one drawing serves light and dark.

import type { ReactNode } from "react";
import { INCURSION_CRESCENT } from "@incursion/propel/icons";

type TPoint = [x: number, y: number, z: number];

const flat = ([x, y, z]: TPoint) => `${((x - y) * 0.866).toFixed(1)},${((x + y) * 0.5 - z).toFixed(1)}`;
const flatten = (points: TPoint[]) => points.map(flat).join(" ");

const DASHES = "4 5";

type TBox = { at: TPoint; size: TPoint; missing?: boolean; strong?: boolean; children?: ReactNode };

/** A block. Its children are drawn on the face to the right, from that face's top left corner. */
function Box({ at: [x, y, z], size: [w, d, h], missing, strong, children }: TBox) {
  const [right, front, top] = [x + w, y + d, z + h];
  const line = { strokeDasharray: missing ? DASHES : undefined, className: strong ? "text-primary" : undefined };
  const fill = (name: string) => (missing ? "none" : `var(--bg-${name})`);
  return (
    <g stroke="currentColor" strokeLinejoin="round" {...line}>
      <polygon
        fill={fill("surface-1")}
        points={flatten([
          [x, y, top],
          [right, y, top],
          [right, front, top],
          [x, front, top],
        ])}
      />
      <polygon
        fill={fill("layer-3")}
        points={flatten([
          [x, front, top],
          [right, front, top],
          [right, front, z],
          [x, front, z],
        ])}
      />
      <polygon
        fill={fill("layer-1")}
        points={flatten([
          [right, front, top],
          [right, y, top],
          [right, y, z],
          [right, front, z],
        ])}
      />
      <g transform={`matrix(.866 -.5 0 1 ${flat([right, front, top])})`}>{children}</g>
    </g>
  );
}

const Mark = ({ x, y, size }: { x: number; y: number; size: number }) => (
  <g transform={`translate(${x} ${y}) scale(${size / 86}) translate(-8 -8)`} fill="currentColor" stroke="none">
    <path fillOpacity="0.45" d={INCURSION_CRESCENT} />
    <circle cx="40" cy="40" r="28" />
  </g>
);

/** Lines of text on a face. */
const Lines = ({ x, y, widths }: { x: number; y: number; widths: number[] }) => (
  <g strokeWidth="4" strokeLinecap="round" opacity="0.45">
    {widths.map((width, index) => (
      <path key={width} d={`M${x} ${y + index * 13}h${width}`} />
    ))}
  </g>
);

const cable = { fill: "none", stroke: "currentColor", strokeDasharray: DASHES };

const SCENES = {
  /** The app on one side, its server on the other, and the cable between them pulled apart. */
  offline: (
    <>
      <Box at={[60, -115, 0]} size={[76, 76, 18]}>
        <Lines x={12} y={9} widths={[26]} />
      </Box>
      <Box at={[60, -115, 27]} size={[76, 76, 18]}>
        <Lines x={12} y={9} widths={[34]} />
      </Box>
      <Box at={[60, -115, 54]} size={[76, 76, 18]}>
        <Lines x={12} y={9} widths={[18]} />
      </Box>
      <polyline
        {...cable}
        points={flatten([
          [98, -38, 0],
          [98, 85, 0],
          [62, 85, 0],
        ])}
      />
      <polyline
        {...cable}
        points={flatten([
          [-66, 85, 0],
          [-6, 85, 0],
        ])}
      />
      <Box at={[-86, 15, 0]} size={[8, 140, 96]} strong>
        <path d="M0 14h140" />
        <Mark x={50} y={34} size={42} />
      </Box>
      <Box at={[-8, 79, 0]} size={[16, 12, 10]} strong />
      <Box at={[46, 79, 0]} size={[16, 12, 10]} strong />
      <path
        className="text-primary"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        d="M-53 35l-2-10M-45 39l4-11M-37 44l9-7"
      />
    </>
  ),
  /** A screen that two of its tiles fell out of. */
  broken: (
    <>
      <Box at={[-60, -70, 0]} size={[8, 160, 112]} strong>
        <path d="M0 16h160" />
        <Mark x={8} y={3} size={10} />
        <g fill="var(--bg-surface-1)">
          <rect x="12" y="28" width="40" height="32" />
          <rect x="60" y="28" width="40" height="32" fill="none" strokeDasharray={DASHES} />
          <rect x="108" y="28" width="40" height="32" />
          <rect x="12" y="68" width="40" height="32" />
          <rect x="60" y="68" width="40" height="32" />
          <rect x="108" y="68" width="40" height="32" fill="none" strokeDasharray={DASHES} />
        </g>
      </Box>
      <Box at={[20, -48, 0]} size={[32, 40, 6]} strong />
      <Box at={[34, 38, 0]} size={[40, 32, 6]} strong />
    </>
  ),
  /** A page behind a padlock. */
  locked: (
    <>
      <Box at={[-60, -70, 0]} size={[8, 160, 112]}>
        <path d="M0 16h160" />
        <Lines x={14} y={34} widths={[70, 112, 92, 120, 54]} />
      </Box>
      <g transform={`matrix(.866 -.5 0 1 ${flat([32, 42, 54])})`} className="text-primary" fill="none">
        <path d="M14 4v-16a18 18 0 0 1 36 0v16" stroke="currentColor" strokeWidth="9" />
        <path d="M14 5v-17a18 18 0 0 1 36 0v17" stroke="var(--bg-surface-1)" strokeWidth="7" />
      </g>
      <Box at={[22, -22, 0]} size={[20, 64, 54]} strong>
        <circle cx="32" cy="23" r="6" fill="currentColor" stroke="none" />
        <path d="M32 24v14" strokeWidth="4" strokeLinecap="round" />
      </Box>
    </>
  ),
  /** Rows of blocks with one gone. */
  missing: (
    <>
      {[-78, -22, 34].flatMap((x) =>
        [-78, -22, 34].map((y) => (
          <Box key={`${x} ${y}`} at={[x, y, 0]} size={[44, 44, 26]} missing={x + y === 68} strong={x + y === 68} />
        ))
      )}
    </>
  ),
};

/** All are 440 wide, so that a line is as thick in each. */
const VIEWS = {
  offline: "-215 -134 440 232",
  broken: "-241 -180 440 260",
  locked: "-257 -180 440 230",
  missing: "-220 -118 440 208",
};

export type TStatusScene = keyof typeof SCENES;

export const StatusScene = ({ scene }: { scene: TStatusScene }) => (
  <svg viewBox={VIEWS[scene]} className="h-auto w-full max-w-sm text-placeholder" aria-hidden>
    {SCENES[scene]}
  </svg>
);
