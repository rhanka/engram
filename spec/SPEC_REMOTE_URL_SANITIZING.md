# SPEC — Sanitizing git remote URLs

Status: **design proposed 2026-12-30 — no implementation**. Baseline: `main` at `415aa191c` (PR #1105, merged after release 0.38.0). Owner choice of 2026-12-30: merge #1105, then settle the remaining remote forms in a note.

## 1. Problem and rule

`repoKey()` (`src/repo-key.ts`) copies the host and path of `origin` into graph ids, so a password left in them is published with the graph. Three reviews of #1105 each found new remote forms that leak one. The cause is always the same: `inspectGitRemote()` (`src/git-remote.ts`) keeps one reading of a string that has two.

- `git@example.com:org@prod/widget.git` is a clean remote with `@` in a folder name.
- `alice@corp.com:FAKE-TOKEN@example.com/acme/widget.git` is an HTTPS URL typed without its scheme.

Both have the shape `a@b:c@d/e.git`. No parser can tell them apart, so fixing forms one at a time never ends.

**Rule: show the host and path only when no reading of the remote puts a secret in them. Otherwise use a hash.**

## 2. How git reads a remote

Checked on git 2.53.0 with `git fetch-pack --diag-url`, `git ls-remote` and `git credential fill`. The *authority* is the `user:password@host:port` part. Git tries the forms in this order:

| Form | Recognised by | Where the authority ends |
|---|---|---|
| `<transport>::<address>` | letters, digits, `+`, `-`, `.`, starting with a letter or digit, then `::` | unknown: git passes `<address>` to the helper unread |
| `<scheme>://…`, except `file` | the same characters, then `://` | `ssh`, `git`: first `/`, after decoding `%XX` once<br>`http`, `https`: first `/`, `?` or `#` |
| local path | `file://…`, or no `:`, or a `/` before the first `:` | no authority; git ignores the host in `file://host/…` |
| scp-like `[user@]host:path` | everything else | first `:` outside `[ ]` |

- In an `ssh://` URL, `bot:a?b@example.com` is host `example.com`. In an `https://` URL it is host `bot:a`.
- The scp-like form has no password. Git reads `user:secret@host:path` as host `user` and path `secret@host:path`.

## 3. Algorithm

An *at-sign* is `@`, or `%40` at any encoding depth (`%2540`, …). An encoded `?` or `#` (`%3F`, `%23`) is recognised at any depth too. Every remote ends as **readable** (§4), **hash** or **local** (§5).

1. Trim. Remove every leading `<transport>::`; the remainder is then a *wrapped* address. Like `main`, accept helper names that git refuses (`my_helper::`, `-helper::`).
2. Pick the form in git's order. A local path is **local**, or **hash** if wrapped. An scp-like string that contains `://` is an error in git: **hash**. In a URL or an scp-like string, a control character or a backslash is a **hash** too, as on `main`.
3. Find the authority before looking for a query: up to the first `/` in a URL, up to the first `:` outside `[ ]` in the scp-like form. If it contains `?` or `#`: **hash**, because git's own transports disagree on the host (§2).
4. Decode a URL authority once, then take the host after its last `@`. It must be a name (letters and digits of any script, `.`, `_`, `-`) or a bracketed IPv6 address, with an optional numeric port in a URL. Otherwise: **hash**. A wrapped scp-like address without `user@` is also a **hash**, because `a:b` may mean something else to the helper.
5. Check everything after the authority, query and fragment included. An at-sign, or an encoded `?` or `#`, is a **hash**. One exception: a single at-sign followed only by `<name>.git` (same characters as a host name). A host without a path is not a repository, so that at-sign belongs to the name. Keep the `.git` condition: without it, `alice@corp.com:FAKE-TOKEN@example.com` is shown.
6. Only now cut at the first `?` or `#`. No path left: **hash**. Otherwise: **readable**.

These steps cover every string, so there is no list of known forms to extend. A character shown in the key is always to the right of any at-sign that could end a password, and to the left of any `?` or `#`.

## 4. What a readable key keeps

`repo:<host>/<path>`, both as written: letter case, explicit port (even `:443`), IPv6 brackets, accents and percent-encoding. Only three things change: `github.com` is matched in any case and written in lower case, slashes at both ends and one final `.git` are removed, and `:` becomes `/` in an scp-like path. The transport, helper, user, password, query and fragment are dropped.

## 5. Fallback keys

- **hash** is `repo:remote/<sha256>`. Its input is the lower-case `<scheme>://`, if there is one, then the text after the last at-sign (all the text if there is none), cut at the next `?` or `#`. Text before an at-sign is never hashed, so a password cannot be guessed from the key. `main` cuts at the first `?` or `#` before it looks for the at-sign, which causes R3.1.
- **local** is `repo:local/<basename>@<8 hex>`, the existing key of a repository without a remote. A local path such as `/srv/git/myrepo.git` had it in 0.38.0. On `main` it gets a hash, so all repositories whose origin is `../upstream.git` share one key.

## 6. Callers

`inspectGitRemote()` stays the only function that extracts text from a raw remote. It returns one new field, `local`, which only `repoKey()` reads. It returns no host, path or `safeUrl` for a plain local path or after a **hash** in steps 2 to 5. The other callers then use the hash, as on `main`: `engram clone` logs and saves the placeholder `https://remote.invalid/remote/<sha256>`, `gh` gets no `--repo`, and `repo_url_hash` comes from the hash. For a `file://` URL, steps 3 to 6 still run, with an empty host allowed, so that `engram clone` can name its folder.

## 7. Costs and limits

- These clean remotes get a hash instead of a readable key: `@` in a folder name, `@` in a last name without `.git`, an encoded `?` or `#`, and git's rare `[user@host:port]:path` form. GitHub and GitLab do not allow `@` in names; self-hosted servers may.
- Two remotes hashed because of an `@` share a key when they end with the same text: `ssh://srv/home/alice@corp.com/notes.git` and `ssh://srv/home/bob@corp.com/notes.git`. The part that tells them apart is the part that may be a password. The alternative is the local key: never shared, but different in every clone, worktree and CI job.
- A secret with no at-sign, `?` or `#` next to it cannot be recognised. `https://FAKE-TOKEN/acme/widget.git` is shown. In a helper address, an invalid port or after an encoded `?`, it goes into the hash.

## 8. Test table

`R2.3` is finding 3 of review 2; in reviews 2 and 3 the numbers follow the "New Defects" list. "hash of `x`" means `repo:remote/` and the sha256 of `x`. † differs from a current test, listed below the table.

| Finding | Remote | Expected |
|---|---|---|
| R1.1 `@` in the userinfo | `user:p@FAKE-TOKEN@gitlab.example.com:acme/widget.git` † | hash of `gitlab.example.com:acme/widget.git` |
| R1.1 | `alice@corp.com@ssh.dev.azure.com:v3/org/proj/repo.git` | `repo:ssh.dev.azure.com/v3/org/proj/repo` |
| R1.2 other schemes, helpers | `git+https://alice@corp.com:FAKE-TOKEN@example.com/acme/widget.git`<br>`gcrypt::https://bot:FAKE-TOKEN@example.com/acme/widget.git` | `repo:example.com/acme/widget` |
| R1.2, R2.2 scheme forgotten | `bot:FAKE-TOKEN@example.com/acme/widget.git`<br>`my_helper::/bot:FAKE-TOKEN@example.com/acme/widget.git` | hash of `example.com/acme/widget.git` |
| R1.2 no path | `https://bot:a@FAKE-TOKEN@example.com:8443/` | hash of `https://example.com:8443/` |
| R1.2, R2.4, R3.3 `file://` host | `file://alice@corp.com:FAKE-TOKEN@fileserver/acme/widget.git` †<br>`file://fileserver/acme/widget.git` † | local |
| R1.3 encoded `@` and `:` | `https://bot%3AFAKE-TOKEN%40example.com/acme/widget.git` | `repo:example.com/acme/widget` |
| R1.3 | `bot:FAKE-TOKEN%40example.com:acme/widget.git` † | hash of `example.com:acme/widget.git` |
| R1.4 IPv6 host | `git@[2001:db8::1]:acme/widget.git` | `repo:[2001:db8::1]/acme/widget` |
| R1.5 GitHub in mixed case | `ssh://git:FAKE-TOKEN@GitHub.com/acme/widget.git` | `repo:github.com/acme/widget`, `gh --repo acme/widget` |
| R1.5 | `git:FAKE-TOKEN@GitHub.com:acme/widget.git` † | hash of `GitHub.com:acme/widget.git`, no `--repo` |
| R1.6 other callers | `https://bot:FAKE-TOKEN@example.com/acme/widget.git` | same `repo_url_hash` for any token, no token in the clone log |
| R1.7 query and fragment | `https://example.com/acme/widget.git?token=FAKE-TOKEN#x` | `repo:example.com/acme/widget` |
| R1.8 missing tests | all rows | this table is the missing list |
| R2.1 `@` in a clean path | `git@example.com:widget@mirror.git` | `repo:example.com/widget@mirror` |
| R2.1 | `git@example.com:org@prod/widget.git` † | hash of `prod/widget.git`: same shape as R3.2 (§1) |
| R2.1, R3.3 host replaced | `git@example.com:org@prod:team/widget.git`<br>`example.com:acme/widget@tag:v1.git` | hash of `prod:team/widget.git`<br>hash of `tag:v1.git` |
| R2.2 `/` in the password | `user:p/FAKE-TOKEN@gitlab.example.com:acme/widget.git` † | hash of `gitlab.example.com:acme/widget.git` |
| R2.2 helper name with `_` | `my_helper::user:FAKE-TOKEN/acme/widget.git` | hash of `user:FAKE-TOKEN/acme/widget.git` |
| R2.2, R3.2 scheme without `//` | `sftp:/bot:FAKE-TOKEN@host/repo.git`<br>`file:alice@corp.com:FAKE-TOKEN@host/repo.git` | hash of `host/repo.git` |
| R2.2 query, scp-like | `git@github.com:acme/widget?token=FAKE-TOKEN` | `repo:github.com/acme/widget`, `gh --repo acme/widget` |
| R2.3 clone shows its input | `FAKE-TOKEN@example.com/acme/widget.git` † | local; the clone shows only the placeholder (§6) |
| R2.4 clean key rewritten | `https://GitLab.com:443/acme/café.git` | `repo:GitLab.com:443/acme/café` |
| R2.4, R3.3 network schemes | `git+ssh://git@example.com/acme/widget.git`<br>`ftps://example.com/acme/widget.git` | `repo:example.com/acme/widget`, as on `main` (local in 0.38.0) |
| R3.1 `?` or `#` in the password | `https://bot:FAKE-TOKEN?rest@example.com/acme/widget.git` | hash of `https://example.com/acme/widget.git` |
| R3.1 | `user:FAKE-TOKEN#rest@gitlab.example.com:acme/widget.git` | hash of `gitlab.example.com:acme/widget.git` |
| R3.1 | `alice@github.com:org/FAKE-TOKEN?rest@gitlab.example.com:acme/widget.git` | same hash, no `--repo` |
| R3.2 e-mail login, no scheme | `alice@corp.com:FAKE-TOKEN@example.com/acme/widget.git`<br>same with `%40` before `example.com`, or after `gcrypt::` | hash of `example.com/acme/widget.git` |
| R3.2 non-ASCII host | `alice@corp.com:FAKE-TOKEN@éxample.com:acme/widget.git` | hash of `éxample.com:acme/widget.git` |
| R3.2 no path | `alice@corp.com:FAKE-TOKEN@example.com:` | hash of `example.com:` |
| R3.3 `@` in a clean path, no user | `example.com:acme/widget@mirror.git` | `repo:example.com/acme/widget@mirror` |
| R3.3 local paths | `/srv/git/team@host:repo.git`, `/srv/git/myrepo.git`<br>`../upstream.git`, `file:///srv/git/myrepo.git` | local |
| R3.4 clone output | `https://FAKE-TOKEN?rest@example.com/acme/widget.git` | log, result, folder and saved origin show only the placeholder or its hash (§6) |
| New, leaks on `main`: proxy, `/` in the password | `https://proxy.example.com/https://bot:FAKE-TOKEN@example.com/acme/widget.git`<br>`https://bot:1234/FAKE-TOKEN@example.com/acme/widget.git` | hash of `https://example.com/acme/widget.git` |
| New, leaks on `main`: no path | `alice@corp.com:FAKE-TOKEN@example.com` | hash of `example.com` |
| New, leaks on `main`: encoded `?` | `https://example.com/acme/widget.git%3Ftoken=FAKE-TOKEN` | hash of the whole text |
| Clean | `https://example.com/acme/widget.git`, `git@example.com:acme/widget.git` | `repo:example.com/acme/widget` |
| Clean, port | `ssh://git@example.com:2222/acme/widget.git` | `repo:example.com:2222/acme/widget` |
| Clean, GitHub | `https://github.com/acme/widget.git`, `git@github.com:acme/widget.git` | `repo:github.com/acme/widget` |
| Clean, ssh alias | `work:acme/widget.git` | `repo:work/acme/widget` |
| Clean, `@` in the last name | `https://example.com/acme/widget@mirror.git` | `repo:example.com/acme/widget@mirror` |
| Clean, `:` in the path | `git@host:acme/widget:mirror@tag.git` | `repo:host/acme/widget/mirror@tag` |
| Clean, proxy | `https://proxy.example.com/https://github.com/acme/widget.git` | `repo:proxy.example.com/https://github.com/acme/widget` |
| Clean, hashed on `main` | `https://éxample.com/acme/widget.git` | `repo:éxample.com/acme/widget` |

† Tests to change: `tests/repo-key.test.ts` lines 112, 120, 131, 133, 140, 141, 142, 146 and 182; `tests/pr.test.ts` line 36; `tests/conversations.test.ts` line 236.

Add one generated test. Put `FAKE-TOKEN` next to each of `@ : / ? # %40 %2540 %3A %2F %3F %23` in front of `@host/path` and `@host:path`, with and without a scheme, a helper or a proxy URL. `FAKE-TOKEN` must never appear in the key, in `safeUrl` or in the output of `engram clone`.
