/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

type Props = {
  title: string;
  /** One line: what this page is for. */
  description: string;
  control?: React.ReactNode;
};

/** The top of a page: its name, what it is for, and its main action. */
export function PageIntro({ title, description, control }: Props) {
  return (
    <header className="flex shrink-0 flex-wrap items-start justify-between gap-3 px-page-x pt-4 pb-3">
      <div className="min-w-0">
        <h1 className="text-18 font-semibold text-primary">{title}</h1>
        <p className="text-13 text-secondary">{description}</p>
      </div>
      {control}
    </header>
  );
}
