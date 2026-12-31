/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
import { Combobox } from "@headlessui/react";
import { Check, ChevronDown } from "lucide-react";
import useSWR from "swr";
import { BrandLogo } from "@/components/common/brand-logo";
import { agileButton, agileField, agileInput } from "./primitives";

const PATH = "/api/users/me/repositories";
const NAMES = { github: "GitHub", gitlab: "GitLab" };
type TAccount = keyof typeof NAMES;
/** `available`: this server can connect the account. `repositories` is null until the person does. */
type TAccounts = Record<TAccount, { available: boolean; repositories: string[] | null }>;

/** The accounts this server can connect, with the repositories of those the person has connected. */
export const useRepositoryAccounts = (wanted: boolean) =>
  useSWR<TAccounts>(wanted ? PATH : null, async () => {
    const response = await fetch(PATH, { credentials: "same-origin" });
    if (!response.ok) throw new Error("not loaded");
    return response.json();
  });

/** A window for approving access at GitHub or GitLab. Its last page says it is done on a BroadcastChannel. */
export const openApproval = (address = "") => window.open(address, "_blank", "popup,width=760,height=800");

/** Where a host says, without an account, whether a public repository exists. */
const LOOK_UP: Record<string, (path: string) => string> = {
  github: (path) => `https://api.github.com/repos/${path}`,
  gitlab: (path) => `https://gitlab.com/api/v4/projects/${encodeURIComponent(path)}`,
  bitbucket: (path) => `https://api.bitbucket.org/2.0/repositories/${path}`,
};

/**
 * The repository's path as its host spells it (deliveries are matched by that exact spelling), or
 * null when the host finds none. A private repository looks the same as a missing one. The path
 * comes back as typed when the host cannot say: it is down, over its limit, or your own server.
 */
export const lookUpRepository = async (provider: string, path: string): Promise<string | null> => {
  const address = LOOK_UP[provider]?.(path);
  if (!address) return path;
  try {
    const response = await fetch(address, { signal: AbortSignal.timeout(5000) });
    if (response.status === 404) return null;
    if (!response.ok) return path;
    const found = (await response.json()) as { full_name?: string; path_with_namespace?: string };
    return found.full_name ?? found.path_with_namespace ?? path;
  } catch {
    return path;
  }
};

const SHOWN = 100;

/** An opened list near the end of the page scrolls into sight. It skips the growing animation
 * (data-qq-grown, core/lib/open-motion.ts), whose small first frame would scroll it back a little. */
const reveal = (list: HTMLElement | null) => list?.scrollIntoView({ block: "nearest" });

const isAccount = (provider: string): provider is TAccount => Object.hasOwn(NAMES, provider);

type Props = {
  /** The tool the repository is at; only GitHub and GitLab accounts can be listed. */
  provider: string;
  label: string;
  value: string;
  onChange: (repository: string) => void;
  disabled?: boolean;
};

/** A repository's path: chosen from the person's own once they connect the account, or typed. */
export function RepositoryField({ provider, label, value, onChange, disabled = false }: Props) {
  const account = isAccount(provider) ? provider : null;
  const { data, mutate } = useRepositoryAccounts(Boolean(account));
  // The account is connected in a window of its own, whose last page says so here (server: auth/page.ts).
  useEffect(() => {
    const channel = new BroadcastChannel("repositories");
    channel.addEventListener("message", () => void mutate());
    return () => channel.close();
  }, [mutate]);
  const [query, setQuery] = useState("");
  const [failed, setFailed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const available = account ? data?.[account].available : false;
  const repositories = account ? data?.[account].repositories : null;
  const found = (repositories ?? []).filter((name) => name.toLowerCase().includes(query.trim().toLowerCase()));

  const connect = () => openApproval(`/api/auth/${account}/start?purpose=repositories`);
  const disconnect = async () => {
    const response = await fetch(`${PATH}/${account}`, { method: "DELETE", credentials: "same-origin" }).catch(
      () => null
    );
    setFailed(!response?.ok);
    await mutate();
  };

  return (
    <div className={agileField}>
      {label}
      <Combobox
        as="div"
        className="relative"
        value={value}
        disabled={disabled}
        onChange={(name: string) => {
          setQuery("");
          onChange(name);
        }}
      >
        {({ open }) => (
          <>
            <Combobox.Input
              aria-label={label}
              required
              maxLength={255}
              autoComplete="off"
              className={agileInput}
              style={repositories ? { paddingRight: 28 } : undefined}
              placeholder={repositories ? "Search your repositories, or type a path" : "owner/repository"}
              onClick={() => !open && button.current?.click()}
              onChange={(event) => {
                setQuery(event.target.value);
                onChange(event.target.value);
              }}
            />
            {repositories && (
              <>
                <Combobox.Button
                  ref={button}
                  aria-label="Show your repositories"
                  className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-tertiary"
                >
                  <ChevronDown className="size-3.5" aria-hidden />
                </Combobox.Button>
                <Combobox.Options
                  ref={reveal}
                  data-qq-grown="1"
                  className="absolute inset-x-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-lg p-1 text-13"
                >
                  {found.slice(0, SHOWN).map((name) => (
                    <Combobox.Option
                      key={name}
                      value={name}
                      className={({ active }) =>
                        `flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-primary ${active ? "bg-layer-transparent-hover" : ""}`
                      }
                    >
                      <BrandLogo brand={account!} className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate" title={name}>
                        {name}
                      </span>
                      {name === value && <Check className="size-3.5 shrink-0" aria-hidden />}
                    </Combobox.Option>
                  ))}
                  {found.length !== Math.min(found.length, SHOWN) && (
                    <li className="px-2 py-1.5 text-12 text-tertiary">
                      {found.length - SHOWN} more. Type to narrow the list.
                    </li>
                  )}
                  {found.length === 0 && (
                    <li className="px-2 py-1.5 text-12 text-tertiary">
                      {repositories.length === 0
                        ? `Your ${NAMES[account!]} account has no repositories.`
                        : "None of your repositories match. You can still use the path you typed."}
                    </li>
                  )}
                </Combobox.Options>
              </>
            )}
          </>
        )}
      </Combobox>
      {available && account && !repositories && (
        <span className="flex flex-col items-start gap-2">
          <button type="button" className={`${agileButton} gap-2`} onClick={connect}>
            <BrandLogo brand={account} className="size-4" />
            Choose from my repositories
          </button>
          <span className="text-12 leading-5 text-secondary">
            Optional: pick from a list instead of typing.{" "}
            {account === "github"
              ? "GitHub will ask for full access, because it has no smaller permission that lists private ones."
              : "GitLab will ask for read access."}{" "}
            Only the names are kept; the access is given back at once.
          </span>
        </span>
      )}
      {repositories && (
        <span className="flex flex-wrap items-center gap-x-3 text-12 text-secondary">
          {repositories.length} {repositories.length === 1 ? "repository" : "repositories"} from {NAMES[account!]}
          <button type="button" className="underline hover:text-primary" onClick={connect}>
            Refresh list
          </button>
          <button type="button" className="underline hover:text-primary" onClick={() => void disconnect()}>
            Remove list
          </button>
        </span>
      )}
      {failed && (
        <span role="alert" className="text-12">
          The list could not be removed. Try again.
        </span>
      )}
    </div>
  );
}
