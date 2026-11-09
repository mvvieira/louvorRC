import Link from "next/link";
import { redirect } from "next/navigation";
import { pageUser, seesAccessLog } from "@/lib/auth";
import { all, run } from "@/lib/db";
import { ddmm, dayName, today } from "@/lib/format";

export const dynamic = "force-dynamic";

type Row = { id: number; name: string; roles: string; last: string | null; n7: number; entradas: number; dev: string | null };
type Ev = { id: number; member_id: number; name: string; at: string; kind: string; path: string; device: string };

/** "2026-10-26 17:05:00" (UTC, do banco) → Date */
const toDate = (at: string) => new Date(at.replace(" ", "T") + "Z");
const quando = (at: string) => toDate(at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
function ha(at: string) {
  const min = Math.round((Date.now() - toDate(at).getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return `há ${d} dia${d === 1 ? "" : "s"}`;
}

/** Log de acesso: quem está usando o app (só o administrador). */
export default async function Acessos({ searchParams }: { searchParams: Promise<{ eu?: string }> }) {
  const me = await pageUser("lider", false); // a própria página de acessos não entra no log
  if (!(await seesAccessLog(me))) redirect("/calendario");
  const withMe = (await searchParams).eu === "1";
  await run("DELETE FROM access_log WHERE at < datetime('now', '-90 days')");

  const people = await all<Row>(
    `SELECT m.id, m.name, m.roles, MAX(a.at) AS last,
       COALESCE(SUM(a.at > datetime('now', '-7 days')), 0) AS n7,
       COALESCE(SUM(a.kind = 'entrada'), 0) AS entradas,
       (SELECT x.device FROM access_log x WHERE x.member_id = m.id ORDER BY x.at DESC LIMIT 1) AS dev
     FROM members m LEFT JOIN access_log a ON a.member_id = m.id
     WHERE m.active = 1 GROUP BY m.id ORDER BY last IS NULL, last DESC, m.name`,
  );
  const events = await all<Ev>(
    `SELECT a.*, m.name FROM access_log a JOIN members m ON m.id = a.member_id
     ${withMe ? "" : "WHERE a.member_id <> ?"} ORDER BY a.id DESC LIMIT 150`,
    withMe ? [] : [me.id],
  );
  // uso por dia (horário de Brasília, UTC-3), últimos 30 dias
  const daily = await all<{ d: string; p: number; n: number }>(
    `SELECT date(at, '-3 hours') AS d, COUNT(DISTINCT member_id) AS p, COUNT(*) AS n FROM access_log
     WHERE at > datetime('now', '-31 days') ${withMe ? "" : "AND member_id <> ?"} GROUP BY d`,
    withMe ? [] : [me.id],
  );
  const byDay = new Map(daily.map((r) => [String(r.d), { p: Number(r.p), n: Number(r.n) }]));
  const t0 = new Date(today() + "T12:00:00Z");
  // começa no primeiro dia com registro (o app é recente), no máximo 30 dias e no mínimo 7
  const first = [...byDay.keys()].sort()[0];
  const span = first ? Math.round((t0.getTime() - new Date(first + "T12:00:00Z").getTime()) / 86400000) + 1 : 7;
  const nDays = Math.min(30, Math.max(7, span));
  const days = Array.from({ length: nDays }, (_, i) => {
    const d = new Date(t0.getTime() - (nDays - 1 - i) * 86400000).toISOString().slice(0, 10);
    return { d, ...(byDay.get(d) ?? { p: 0, n: 0 }) };
  });
  const peak = Math.max(1, ...days.map((x) => x.p));
  const top = days.reduce((a, b) => (b.p > a.p ? b : a), days[0]);
  const step = peak <= 4 ? 1 : Math.ceil(peak / 4);
  const ticks = Array.from({ length: Math.floor(peak / step) + 1 }, (_, i) => i * step);

  const cultos = new Map((await all<{ id: number; date: string; title: string }>("SELECT id, date, title FROM services"))
    .map((c) => [Number(c.id), `${dayName(c.date)} ${ddmm(c.date)} · ${c.title}`]));

  const pagina = (p: string) => {
    const [path, q = ""] = p.split("?");
    const c = path.match(/^\/cultos\/(\d+)/);
    if (c) return `Culto ${cultos.get(Number(c[1])) ?? `#${c[1]}`}`;
    if (path.startsWith("/disponibilidade")) return q.includes("ver=equipe") ? "Disponibilidade · Equipe" : "Disponibilidade";
    if (path.startsWith("/escala/distribuir")) return "Distribuir escala";
    if (/^\/musicas\/\d+/.test(path)) return "Música";
    const names: Record<string, string> = { "/calendario": "Calendário", "/cultos": "Cultos", "/escala": "Escala", "/musicas": "Músicas", "/musicas/importar": "Importar do Drive", "/equipe": "Equipe", "/acessos": "Acessos" };
    return names[path] ?? path;
  };

  const used = people.filter((p) => p.last && (withMe || Number(p.id) !== me.id));
  const never = people.filter((p) => !p.last);
  const active7 = people.filter((p) => Number(p.n7) > 0).length;

  return (
    <div className="acessos">
      <div className="esc-top">
        <h2>Acessos</h2>
        <Link className="btn small" href={withMe ? "/acessos" : "/acessos?eu=1"}>{withMe ? "Esconder os meus" : "Mostrar os meus"}</Link>
      </div>
      <p className="muted">Só a administração vê esta página. Guarda os últimos 90 dias; a mesma página da mesma pessoa conta uma vez a cada 10 minutos.</p>

      <div className="acc-nums">
        <div><b>{people.length - never.length}</b><span>de {people.length} já entraram</span></div>
        <div><b>{active7}</b><span>usaram nos últimos 7 dias</span></div>
        <div><b>{never.length}</b><span>nunca entraram</span></div>
      </div>

      <section className="sec">
        <h3>Pessoas por dia <small>últimos {nDays} dias</small></h3>
        <div className="acc-chart" role="img" aria-label={`Pessoas que usaram o app por dia nos últimos ${nDays} dias; o maior foi ${top.p} em ${ddmm(top.d)}`}>
          <div className="acc-y" aria-hidden="true">{ticks.map((v) => <span key={v} style={{ bottom: `${(v / peak) * 100}%` }}>{v}</span>)}</div>
          <div className={`acc-plot${nDays > 16 ? " dense" : ""}`}>
            {ticks.map((v) => <i key={v} className="acc-grid" style={{ bottom: `${(v / peak) * 100}%` }} />)}
            {days.map((x, i) => (
              <div key={x.d} className={`acc-col${x.d === today() ? " today" : ""}`} tabIndex={0}>
                <span className="acc-bar" style={{ height: `${(x.p / peak) * 100}%` }}>{x.p > 0 && <span className="acc-val">{x.p}</span>}</span>
                <span className="acc-tip"><b>{dayName(x.d)} {ddmm(x.d)}</b>{x.p} pessoa{x.p === 1 ? "" : "s"} · {x.n} página{x.n === 1 ? "" : "s"}</span>
                <span className={`acc-x${i === 0 || dayName(x.d) === "dom" || x.d === today() ? " key" : ""}`}>
                  <b>{i === 0 || x.d.endsWith("-01") ? ddmm(x.d) : x.d.slice(8)}</b>{x.d === today() ? "hoje" : dayName(x.d)}
                </span>
              </div>
            ))}
          </div>
        </div>
        <p className="muted acc-cap">Cada barra é um dia: quantas pessoas diferentes abriram o app{withMe ? "" : " (sem contar você)"}. Passe o dedo ou o mouse para ver o dia.</p>
      </section>

      {never.length > 0 && (
        <section className="sec">
          <h3>Ainda não entraram <small>{never.length}</small></h3>
          <p className="acc-never">{never.map((p) => <span key={p.id} className="chip">{p.name}</span>)}</p>
        </section>
      )}

      <section className="sec">
        <h3>Por pessoa</h3>
        {used.length === 0 ? <p className="muted">Ninguém além de você entrou ainda.</p> : (
          <div className="acc-table">
            <table>
              <thead><tr><th>Pessoa</th><th>Último acesso</th><th>Aparelho</th><th>Páginas (7 dias)</th><th>Entradas</th></tr></thead>
              <tbody>
                {used.map((p) => (
                  <tr key={p.id}>
                    <td><b>{p.name}</b><br /><span className="muted">{p.roles}</span></td>
                    <td title={quando(p.last!)}>{ha(p.last!)}</td>
                    <td>{p.dev}</td>
                    <td>{Number(p.n7)}</td>
                    <td>{Number(p.entradas)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sec">
        <h3>Últimos movimentos</h3>
        {events.length === 0 ? <p className="muted">Nada registrado ainda.</p> : (
          <ol className="acc-log">
            {events.map((e) => (
              <li key={e.id}>
                <span className="muted">{quando(e.at)}</span>
                <b>{e.name}</b>
                <span>{e.kind === "entrada" ? <span className="chip ok">entrou</span> : pagina(e.path)}</span>
                <span className="muted">{e.device}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
