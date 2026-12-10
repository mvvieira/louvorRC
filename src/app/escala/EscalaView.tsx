import Link from "next/link";
import { can, type User } from "@/lib/auth";
import { approverName, isApprover, monthStatus, officialServices } from "@/lib/escala-status";
import { all, type Member, type Service } from "@/lib/db";
import { dayName, ddmm, MESES, shiftMonth as shift, today } from "@/lib/format";
import { FUNCOES, serviceType, splitRoles } from "@/lib/roles";
import { addServiceMember, approveEscala, reopenEscala, setServiceMember } from "../actions";
import ConfirmButton from "../ConfirmButton";
import CopyButton from "../CopyButton";
import SlotSelect, { type SlotPerson } from "../SlotSelect";

type Slot = { id: number; service_id: number; member_id: number; role: string; name: string };

/**
 * Escala do mês. Em /escala é só leitura (com o destaque amarelo de quem está usando);
 * em /escala/montar (liderança) as células viram seletores e aparecem as ações de montar.
 */
export default async function EscalaView({ month, me, edit, done }: { month: string; me: User; edit: boolean; done?: string }) {
  const t = today();
  const base = edit ? "/escala/montar" : "/escala";
  const [y, m] = month.split("-");
  const mesNome = MESES[Number(m) - 1];

  const status = await monthStatus(month);
  // cultos oficializados sozinhos enquanto o mês está em rascunho
  const solo = status.official ? new Set<number>() : await officialServices(month);
  const lider = can(me, "lider");
  const approver = await isApprover(me);
  const who = await approverName();
  const quando = status.at ? new Date(status.at.replace(" ", "T") + "Z").toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const nav = (
    <div className="month">
      <Link className="btn icon" href={`${base}?m=${shift(month, -1)}`} aria-label="Mês anterior">‹</Link>
      <h2>{edit ? "Montar · " : ""}{mesNome} {y}</h2>
      <Link className="btn icon" href={`${base}?m=${shift(month, 1)}`} aria-label="Próximo mês">›</Link>
      {!status.official && <span className="draft-flag" title={`Ainda não é a escala oficial: aguardando a aprovação de ${who}`}>Rascunho</span>}
    </div>
  );
  // equipe vê os cultos do mês; em rascunho, os nomes só dos cultos que já aconteceram (até ontem)
  const hidden = !edit && !lider && !status.official;

  const cs = await all<Service>("SELECT * FROM services WHERE date LIKE ? ORDER BY date, id", [`${month}-%`]);
  const slots = await all<Slot>(
    `SELECT sm.id, sm.service_id, sm.member_id, sm.role, mb.name FROM service_members sm
     JOIN members mb ON mb.id=sm.member_id JOIN services s ON s.id=sm.service_id
     WHERE s.date LIKE ? AND (? = 0 OR s.date < ? OR s.id IN (SELECT service_id FROM escala_culto_oficial)) ORDER BY sm.id`,
    [`${month}-%`, hidden ? 1 : 0, t],
  );
  const people = edit ? await all<Member>("SELECT id, name, roles FROM members WHERE active=1 ORDER BY name") : [];
  const slotPeople: SlotPerson[] = people.map((p) => ({ id: Number(p.id), name: p.name, roles: splitRoles(p.roles) }));
  const availRows = await all<{ service_id: number; member_id: number; available: number }>(
    `SELECT a.service_id, a.member_id, a.available FROM availability a JOIN services s ON s.id=a.service_id WHERE s.date LIKE ?`,
    [`${month}-%`],
  );
  const awayAt = (sid: number) => availRows.filter((a) => Number(a.service_id) === sid && !Number(a.available)).map((a) => Number(a.member_id));
  const okAt = (sid: number) => availRows.filter((a) => Number(a.service_id) === sid && Number(a.available)).map((a) => Number(a.member_id));
  const roleOf = (s: Slot) => s.role || "Equipe";
  const at = (sid: number, role?: string) => slots.filter((s) => Number(s.service_id) === sid && (!role || roleOf(s) === role));
  const extra = [...new Set(slots.map(roleOf))].filter((r) => !FUNCOES.includes(r));
  const fs = [...FUNCOES, ...extra].filter((r) => edit || slots.some((s) => roleOf(s) === r));
  // quem está usando o app: destaque amarelo como no calendário
  const yours = (c: Service) => at(Number(c.id)).filter((s) => Number(s.member_id) === me.id);
  const yourCs = cs.filter((c) => yours(c).length);
  const col = (c: Service) => (yours(c).length ? " mine" : "");
  // na Escala (só leitura), cada culto de mês ainda não aprovado leva o selo de rascunho
  const draft = (c: Service) => !edit && !status.official && c.date >= t && !solo.has(Number(c.id));

  // Montar: resumo de quantas escalas cada um pegou no mês (com os cultos de cada um na dica)
  const okIds = edit ? new Set((await all<{ member_id: number }>(
    `SELECT DISTINCT a.member_id FROM availability a JOIN services s ON s.id=a.service_id WHERE s.date LIKE ? AND a.available=1`,
    [`${month}-%`],
  )).map((r) => Number(r.member_id))) : new Set<number>();
  const svc = new Map(cs.map((c) => [Number(c.id), c]));
  const perPerson = new Map<number, { name: string; items: string[] }>();
  for (const sl of slots) {
    const c = svc.get(Number(sl.service_id));
    if (!c) continue;
    const e = perPerson.get(Number(sl.member_id)) ?? { name: sl.name, items: [] };
    e.items.push(`${ddmm(c.date)} ${roleOf(sl)}`);
    perPerson.set(Number(sl.member_id), e);
  }
  const byCount = new Map<number, { id: number; name: string; items: string[] }[]>();
  for (const [id, e] of perPerson) byCount.set(e.items.length, [...(byCount.get(e.items.length) ?? []), { id, ...e }]);
  const countRows = [...byCount].sort((a, b) => b[0] - a[0]).map(([n, ps]) => [n, ps.sort((a, b) => a.name.localeCompare(b.name))] as const);
  // por função: quantas vezes cada um fez a função no mês; quem faz a função, marcou "posso" e ficou sem aparece apagado
  const roleRows = fs.map((role) => {
    const m = new Map<number, { name: string; items: string[] }>();
    for (const sl of slots.filter((x) => roleOf(x) === role)) {
      const c = svc.get(Number(sl.service_id));
      if (!c) continue;
      const e = m.get(Number(sl.member_id)) ?? { name: sl.name, items: [] };
      e.items.push(ddmm(c.date));
      m.set(Number(sl.member_id), e);
    }
    const list = [...m].map(([id, e]) => ({ id, ...e })).sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
    const zero = slotPeople.filter((p) => p.roles.includes(role) && !m.has(p.id) && okIds.has(p.id));
    return { role, total: list.reduce((n, p) => n + p.items.length, 0), list, zero };
  }).filter((r) => r.total || r.zero.length);
  const idle = people.filter((p) => !perPerson.has(Number(p.id)) && okIds.has(Number(p.id)));

  const L = [`📅 *ESCALA RC LOUVOR – ${mesNome.toUpperCase()} ${y}*`];
  for (const c of cs) {
    L.push("", `🔥 *${dayName(c.date).toUpperCase()} ${ddmm(c.date)} – ${c.title.toUpperCase()}*`);
    for (const f of fs) {
      const ns = at(Number(c.id), f).map((s) => s.name);
      if (ns.length) L.push(`${f}: ${ns.join(", ")}`);
    }
  }

  return (
    <>
      <div className="esc-top esc-full">
        {nav}
        {edit && <Link className="btn primary" href={`/escala/distribuir?m=${month}`}>Distribuir automaticamente</Link>}
        {edit && <CopyButton text={L.join("\n")} label="Copiar escala do mês" done="Escala copiada" className="btn" />}
      </div>

      {edit && cs.length > 0 && (
        <div className={`approve-bar${status.official ? " ok" : ""}`}>
          {status.official ? (
            <span>✓ <b>Escala oficial</b>{status.by ? ` · aprovada por ${status.by}` : ""}{quando ? ` em ${quando}` : ""}. Toda a equipe já vê. Trocas feitas aqui aparecem na hora.</span>
          ) : (
            <span><b>Rascunho</b> · só a liderança vê a escala de {mesNome}. {approver ? "Quando estiver pronta, aprove para todos verem." : `Aguardando a aprovação de ${who}.`}</span>
          )}
          {approver && (
            <form action={status.official ? reopenEscala : approveEscala}>
              <input type="hidden" name="month" value={month} />
              {status.official ? (
                <ConfirmButton className="btn small" message={`Reabrir a escala de ${mesNome}? Ela some para a equipe até você aprovar de novo.`}>Reabrir para ajustes</ConfirmButton>
              ) : (
                <ConfirmButton className="btn primary" message={`Aprovar a escala de ${mesNome}? Ela passa a aparecer para toda a equipe.`}>Aprovar escala de {mesNome}</ConfirmButton>
              )}
            </form>
          )}
        </div>
      )}

      {hidden && (
        <p className="edit-hint">A escala de {mesNome} está sendo montada. Os cultos que já aconteceram mostram quem serviu; os próximos aparecem quando a liderança aprovar.</p>
      )}

      {!edit && lider && !status.official && (
        <p className="edit-hint">Rascunho: só a liderança está vendo a escala de {mesNome}. Ela aparece para a equipe quando {who} aprovar em Montar escala.</p>
      )}

      {done !== undefined && (
        <p className="edit-hint">✓ {done} pessoa{done === "1" ? "" : "s"} lançada{done === "1" ? "" : "s"} na escala pela distribuição automática. Para trocar alguém, escolha outra pessoa na célula.</p>
      )}

      {edit ? (
        <p className="edit-hint">
          Escolha outra pessoa na célula para trocar, “✕ Tirar da escala” para tirar, ou “+ acrescentar” para pôr mais alguém. Cada mudança salva na hora.
        </p>
      ) : hidden ? null : (
        <p className="today-mine esc-mine">
          <span className="you-dot">★</span>
          {yourCs.length
            ? <>Você está em <b>{yourCs.length} culto{yourCs.length === 1 ? "" : "s"}</b> em {mesNome}: {yourCs.map((c, i) => (
                <span key={c.id}>{i > 0 && " · "}{dayName(c.date)} {ddmm(c.date)} ({yours(c).map(roleOf).join(", ")})</span>
              ))}</>
            : <>Você não está escalado em {mesNome}.</>}
        </p>
      )}

      {cs.length === 0 ? (
        <div className="grid-wrap">
          <p className="empty-month">Nenhum culto cadastrado em {mesNome}. Crie os cultos na aba <Link href="/cultos">Cultos</Link>.</p>
        </div>
      ) : (
        <>
          <div className={`grid-wrap${edit ? " editing" : " has-grid"}`}>
            <table className="eg">
              <colgroup><col />{cs.map((c) => <col key={c.id} className={[c.date === t && "today", yours(c).length && "mine"].filter(Boolean).join(" ") || undefined} />)}</colgroup>
              <thead>
                <tr>
                  <th className="corner" />
                  {cs.map((c) => (
                    <th key={c.id} className={yours(c).length ? "mine" : undefined}>
                      <Link className="colh" href={`/cultos/${c.id}`} title="Abrir culto" style={{ "--tc": `var(--t-${serviceType(c.title)[0]})` } as React.CSSProperties}>
                        <span className="dw">{dayName(c.date)}</span>
                        <span className="dn">{c.date.slice(8, 10)}</span>
                        <span className="tt">{c.title}</span>
                        {yours(c).length > 0 && <span className="ev-you">★ Você</span>}
                        {draft(c) && <span className="draft-flag small">Rascunho</span>}
                        {edit && solo.has(Number(c.id)) && <span className="draft-flag small ok" title="Oficializado sozinho: a equipe já vê">Oficial</span>}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fs.length === 0 && (
                  <tr><th scope="row">Escala</th>{cs.map((c) => <td key={c.id} className={`empty${col(c)}`}>·</td>)}</tr>
                )}
                {fs.map((f) => (
                  <tr key={f}>
                    <th scope="row">{f}</th>
                    {cs.map((c) => {
                      const ss = at(Number(c.id), f);
                      if (edit) {
                        const busy = at(Number(c.id)).map((s) => Number(s.member_id));
                        const common = { serviceId: Number(c.id), role: f, people: slotPeople, busy, away: awayAt(Number(c.id)), ok: okAt(Number(c.id)), change: setServiceMember, add: addServiceMember };
                        return (
                          <td key={c.id} className={`edit-cell${col(c)}`}>
                            {ss.map((s) => <SlotSelect key={s.id} {...common} slotId={Number(s.id)} current={Number(s.member_id)} />)}
                            <SlotSelect {...common} />
                          </td>
                        );
                      }
                      return ss.length ? (
                        <td key={c.id} className={col(c).trim() || undefined}>{ss.map((s, i) => {
                          const off = awayAt(Number(c.id)).includes(Number(s.member_id));
                          return <span key={i} className={`p${Number(s.member_id) === me.id ? " you" : ""}${off ? " away" : ""}`} title={off ? "Marcou que não pode neste culto" : undefined}>{off && "⚠ "}{s.name}</span>;
                        })}</td>
                      ) : <td key={c.id} className={`empty${col(c)}`}>·</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {edit && slots.length > 0 && (
            <section className="dist-load esc-load">
              <h3>Escalas por pessoa em {mesNome}</h3>
              <p className="muted">{perPerson.size} pessoa{perPerson.size === 1 ? "" : "s"} na escala, {slots.length} vaga{slots.length === 1 ? "" : "s"} preenchida{slots.length === 1 ? "" : "s"}. Passe o dedo ou o mouse no nome para ver os cultos.</p>
              <div className="acc-table dist-roles">
                <table>
                  <tbody>
                    {countRows.map(([n, ps]) => (
                      <tr key={n}>
                        <th scope="row">{n} escala{n === 1 ? "" : "s"}<br /><span className="muted">{ps.length} pessoa{ps.length === 1 ? "" : "s"}</span></th>
                        <td>{ps.map((p) => <span key={p.id} className="chip" title={p.items.join(" · ")}>{p.name} <b>{n}</b></span>)}</td>
                      </tr>
                    ))}
                    {idle.length > 0 && (
                      <tr>
                        <th scope="row">Sem escala<br /><span className="muted">marcaram “posso”</span></th>
                        <td>{idle.map((p) => <span key={p.id} className="chip zero">{p.name} <b>0</b></span>)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <h3>Por função</h3>
              <p className="muted">Quantas vezes cada um faz a função no mês. Apagado: faz a função e marcou “posso”, mas ficou sem escala nela.</p>
              <div className="acc-table dist-roles">
                <table>
                  <tbody>
                    {roleRows.map(({ role, total, list, zero }) => (
                      <tr key={role}>
                        <th scope="row">{role}<br /><span className="muted">{total} escala{total === 1 ? "" : "s"}</span></th>
                        <td>
                          {list.map((p) => <span key={p.id} className="chip" title={p.items.join(" · ")}>{p.name} <b>{p.items.length}</b></span>)}
                          {zero.map((p) => <span key={p.id} className="chip zero" title="Faz a função e marcou que pode, mas ficou sem escala nela">{p.name} <b>0</b></span>)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <div className={`cards${edit ? " hidden" : ""}`}>
            {cs.map((c) => (
              <Link key={c.id} href={`/cultos/${c.id}`} className={`ccard${yours(c).length ? " mine" : ""}`}
                style={{ "--tc": `var(--t-${serviceType(c.title)[0]})` } as React.CSSProperties}>
                {yours(c).length > 0 && <span className="ev-you">★ Você · {yours(c).map(roleOf).join(", ")}</span>}
                <h3>{dayName(c.date)} {ddmm(c.date)} · {c.title}{draft(c) && <> <span className="draft-flag small">Rascunho</span></>}</h3>
                <dl>
                  {fs.filter((f) => at(Number(c.id), f).length).map((f) => (
                    <div key={f} style={{ display: "contents" }}>
                      <dt>{f}</dt>
                      <dd>{at(Number(c.id), f).map((s, i) => (
                        <span key={i}>{i > 0 && ", "}<span className={Number(s.member_id) === me.id ? "you" : undefined}>{s.name}</span></span>
                      ))}</dd>
                    </div>
                  ))}
                </dl>
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}
