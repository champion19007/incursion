/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { StatusScene } from "./status-scene";
import type { TStatusScene } from "./status-scene";

type Props = {
  scene: TStatusScene;
  title: string;
  /** What happened, and what to do about it. */
  description: string;
  /** Buttons or links. */
  children?: ReactNode;
};

/** Says why there is nothing to show here. Fills the space it is given. */
export const StatusPage = ({ scene, title, description, children }: Props) => (
  <div className="flex h-full w-full overflow-y-auto bg-surface-1 p-6">
    <div className="m-auto flex w-full max-w-md flex-col items-center text-center">
      <StatusScene scene={scene} />
      <h1 className="mt-6 text-18 font-semibold text-primary">{title}</h1>
      <p className="mt-2 text-14 leading-6 text-secondary">{description}</p>
      {children && <div className="mt-6 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  </div>
);
