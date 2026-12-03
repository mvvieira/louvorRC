"use client";
import { useRef, useState } from "react";

export type Person = { id: number; name: string; roles: string; ha: string; quando: string; dev: string; n7: number; entradas: number };
/** label vazio = entrada pelo "Quem é você?" */
export type Move = { id: number; memberId: number; name: string; quando: string; label: string; device: string };

const PER_PAGE = 15;

/** Paginação simples: 15 linhas por página. */
function usePage<T>(items: T[]) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  const p = Math.min(page, pages - 1);
  return { rows: items.slice(p * PER_PAGE, (p + 1) * PER_PAGE), page: p, pages, setPage };
}

function Pager({ page, pages, total, setPage }: { page: number; pages: number; total: number; setPage: (n: number) => void }) {
  if (pages <= 1) return null;
  const from = page * PER_PAGE + 1;
  const to = Math.min(total, (page + 1) * PER_PAGE);
  return (
    <nav className="acc-pager" aria-label="Paginação">
      <button type="button" className="btn small" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Anterior</button>
      <span className="muted">{from}–{to} de {total} · página {page + 1} de {pages}</span>
      <button type="button" className="btn small" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Próxima ›</button>
    </nav>
  );
}

const What = ({ m }: { m: Pick<Move, "label"> }) => (m.label ? <span>{m.label}</span> : <span><span className="chip ok">entrou</span></span>);

export default function AccessTables({ people, moves, history }: { people: Person[]; moves: Move[]; history: Record<number, Move[]> }) {
  const pp = usePage(people);
  const mv = usePage(moves);
  const dlg = useRef<HTMLDialogElement>(null);
  const [who, setWho] = useState<{ id: number; name: string } | null>(null);

  const open = (id: number, name: string) => { setWho({ id, name }); dlg.current?.showModal(); };
  const NameBtn = ({ id, name }: { id: number; name: string }) => (
    <button type="button" className="acc-name" onClick={() => open(id, name)} title="Ver últimas páginas">{name}</button>
  );
  const hist = who ? history[who.id] ?? [] : [];

  return (
    <>
      <section className="sec">
        <h3>Por pessoa <small>{people.length}</small></h3>
        {people.length === 0 ? <p className="muted">Ninguém além de você entrou ainda.</p> : (
          <>
            <div className="acc-table">
              <table>
                <thead><tr><th>Pessoa</th><th>Último acesso</th><th>Aparelho</th><th>Páginas (7 dias)</th><th>Entradas</th></tr></thead>
                <tbody>
                  {pp.rows.map((p) => (
                    <tr key={p.id}>
                      <td><NameBtn id={p.id} name={p.name} /><br /><span className="muted">{p.roles}</span></td>
                      <td title={p.quando}>{p.ha}</td>
                      <td>{p.dev}</td>
                      <td>{p.n7}</td>
                      <td>{p.entradas}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={pp.page} pages={pp.pages} total={people.length} setPage={pp.setPage} />
          </>
        )}
      </section>

      <section className="sec">
        <h3>Últimos movimentos</h3>
        {moves.length === 0 ? <p className="muted">Nada registrado ainda.</p> : (
          <>
            <ol className="acc-log">
              {mv.rows.map((e) => (
                <li key={e.id}>
                  <span className="muted">{e.quando}</span>
                  <NameBtn id={e.memberId} name={e.name} />
                  <What m={e} />
                  <span className="muted">{e.device}</span>
                </li>
              ))}
            </ol>
            <Pager page={mv.page} pages={mv.pages} total={moves.length} setPage={mv.setPage} />
          </>
        )}
      </section>

      <dialog ref={dlg} onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }} onClose={() => setWho(null)}>
        <div className="dlg">
          <h3>{who?.name} <small className="muted">últimas páginas</small></h3>
          {hist.length === 0 ? <p className="muted">Nada registrado nos últimos 90 dias.</p> : (
            <ol className="acc-log acc-hist">
              {hist.map((e) => (
                <li key={e.id}>
                  <span className="muted">{e.quando}</span>
                  <What m={e} />
                  <span className="muted">{e.device}</span>
                </li>
              ))}
            </ol>
          )}
          <div className="dlg-foot">
            <span className="muted">{hist.length >= 15 ? "Mostrando as 15 mais recentes." : ""}</span>
            <button type="button" className="btn" onClick={() => dlg.current?.close()}>Fechar</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
