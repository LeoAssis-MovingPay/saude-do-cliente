import { ListaTickets } from '../componentes/tickets/Tickets';

/** SUP (suporte) e DSMM (desenvolvimento) do Jira, com vínculos e empresas afetadas. */
export function Tickets() {
  return (
    <>
      <header>
        <span className="suave">Jira</span>
        <h1>Tickets</h1>
        <p className="suave" style={{ margin: '6px 0 0', maxWidth: 780 }}>
          SUP é o suporte (primeiro contato, tem que ser rápido). DSMM é desenvolvimento: bug pode demorar
          mais, e pedido entregue conta pontos para o cliente. Um DSMM afeta a empresa do SUP ligado a ele.
        </p>
      </header>
      <ListaTickets />
    </>
  );
}
