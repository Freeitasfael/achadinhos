"use client";
/**
 * Fila com arrastar (computador e celular): segura no ⠿ e arrasta para a posição que quiser.
 * Usa eventos de "ponteiro", que funcionam igual com mouse e com o dedo.
 */
import { useEffect, useRef, useState, useTransition } from "react";
import { Prod, type ProdCard } from "@/lib/ui";

export type FilaItem = { id: string; offerId: string; pos: number; pinned: boolean; card: ProdCard };
type Actions = {
  remove: (offerId: string) => Promise<void>;
  toFront: (itemId: string) => Promise<void>;
  reorder: (ids: string[]) => Promise<void>;
  unpin: (itemId: string) => Promise<void>;
};

export default function FilaGrid({ items, draggable, actions }: { items: FilaItem[]; draggable: boolean; actions: Actions }) {
  const [order, setOrder] = useState(items);
  const [drag, setDrag] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const startIdx = useRef(-1);
  const pointer = useRef({ y: 0 });
  useEffect(() => setOrder(items), [items]);

  // a tela fica onde estava: o cartão que furou a fila sobe, mas você continua no mesmo ponto da lista
  const keepY = useRef<number | null>(null);
  const run = (fn: () => Promise<void>) => { keepY.current = window.scrollY; start(fn); };
  useEffect(() => {
    if (pending || keepY.current == null) return;
    const y = keepY.current; keepY.current = null;
    requestAnimationFrame(() => window.scrollTo(0, y));
  }, [pending, items]);

  // rolagem automática quando o dedo/mouse chega perto da borda da tela
  useEffect(() => {
    if (!drag) return;
    const t = setInterval(() => {
      const y = pointer.current.y, h = window.innerHeight;
      if (y < 90) window.scrollBy(0, -14);
      else if (y > h - 110) window.scrollBy(0, 14);
    }, 16);
    return () => clearInterval(t);
  }, [drag]);

  function onDown(e: React.PointerEvent, id: string) {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    startIdx.current = order.findIndex((o) => o.id === id);
    pointer.current.y = e.clientY;
    setDrag(id);
  }
  function onMove(e: React.PointerEvent) {
    if (!drag) return;
    pointer.current.y = e.clientY;
    const over = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-qid]");
    const overId = over?.dataset.qid;
    if (!overId || overId === drag) return;
    setOrder((cur) => {
      const from = cur.findIndex((o) => o.id === drag), to = cur.findIndex((o) => o.id === overId);
      if (from < 0 || to < 0) return cur;
      const next = [...cur];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }
  function onUp() {
    if (!drag) return;
    const to = order.findIndex((o) => o.id === drag);
    setDrag(null);
    if (to === startIdx.current || to < 0) return;
    start(() => actions.reorder(order.slice(0, to + 1).map((o) => o.id)));
  }

  return (
    <div className={`prods${pending ? " busy" : ""}`} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      {order.map((i, idx) => (
        <div key={i.id} data-qid={i.id} className={`qcard${drag === i.id ? " dragging" : ""}`}>
          {draggable && <span className="qhandle" title="Segure e arraste" onPointerDown={(e) => onDown(e, i.id)}>⠿</span>}
          <Prod p={i.card}>
            <div className="qpos">
              <b>{draggable ? idx + 1 : i.pos}º</b>{i.pinned && <span title="Posição fixada por você"> 📌</span>}
            </div>
            <div className="qbtns">
              {(draggable ? idx : i.pos - 1) > 0 &&
                <button className="sm primary" disabled={pending} onClick={() => run(() => actions.toFront(i.id))}>⬆ Furar fila</button>}
              {i.pinned && <button className="sm" disabled={pending} title="Volta para a ordem automática" onClick={() => run(() => actions.unpin(i.id))}>Soltar</button>}
              <button className="sm ghost" disabled={pending} onClick={() => run(() => actions.remove(i.offerId))}>Tirar da fila</button>
            </div>
          </Prod>
        </div>
      ))}
    </div>
  );
}
