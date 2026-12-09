import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { Layout, LeituraParaVisualizacao, SoAdmin } from './componentes/Layout';
import { Cadastro } from './paginas/Cadastro';
import { Empresa } from './paginas/Empresa';
import { Empresas } from './paginas/Empresas';
import { EntradaClientes } from './paginas/EntradaClientes';
import { Gerencia } from './paginas/Gerencia';
import { Lancar } from './paginas/Lancar';
import { Logs } from './paginas/Logs';
import { MinhaConta } from './paginas/MinhaConta';
import { SaudeFonte } from './paginas/SaudeFonte';
import { Sobre } from './paginas/Sobre';
import { Sugestoes } from './paginas/Sugestoes';
import { Tickets } from './paginas/Tickets';
import { Tpv } from './paginas/Tpv';
import { Usuario } from './paginas/Usuario';
import { Usuarios } from './paginas/Usuarios';
import { VisaoGeral } from './paginas/VisaoGeral';
import './estilos/global.css';

const consultas = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });

/** Nova tela: crie em `paginas/` e registre a rota aqui (e o link em `Layout`). */
const rotas = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <VisaoGeral /> },
      { path: '/empresas', element: <Empresas /> },
      { path: '/empresas/ocultas', element: <Empresas grupo="ocultas" /> },
      { path: '/empresas/internas', element: <Empresas grupo="internas" /> },
      { path: '/empresas/:id', element: <Empresa /> },
      { path: '/usuarios', element: <Usuarios /> },
      { path: '/usuarios/:id', element: <Usuario /> },
      { path: '/tickets', element: <Tickets /> },
      {
        path: '/sugestoes',
        element: (
          <LeituraParaVisualizacao>
            <Sugestoes />
          </LeituraParaVisualizacao>
        ),
      },
      {
        path: '/lancar',
        element: (
          <SoAdmin>
            <Lancar />
          </SoAdmin>
        ),
      },
      {
        path: '/tpv',
        element: (
          <LeituraParaVisualizacao>
            <Tpv />
          </LeituraParaVisualizacao>
        ),
      },
      {
        path: '/cadastro',
        element: (
          <LeituraParaVisualizacao>
            <Cadastro />
          </LeituraParaVisualizacao>
        ),
      },
      {
        path: '/entrada',
        element: (
          <LeituraParaVisualizacao>
            <EntradaClientes />
          </LeituraParaVisualizacao>
        ),
      },
      { path: '/logs', element: <Logs /> },
      { path: '/logs/:fonte', element: <SaudeFonte /> },
      { path: '/sobre', element: <Sobre /> },
      { path: '/conta', element: <MinhaConta /> },
      // o Layout mostra a tela de criar/trocar senha antes do login
      { path: '/definir-senha', element: null },
      {
        path: '*',
        element: (
          <section className="cartao">
            <h1 style={{ fontSize: 20 }}>Página não encontrada</h1>
            <a href="/">Voltar para a visão geral</a>
          </section>
        ),
      },
      {
        path: '/gerencia',
        element: (
          <SoAdmin>
            <Gerencia />
          </SoAdmin>
        ),
      },
    ],
  },
]);

const raiz = document.getElementById('raiz');
if (raiz) {
  createRoot(raiz).render(
    <StrictMode>
      <QueryClientProvider client={consultas}>
        <RouterProvider router={rotas} />
      </QueryClientProvider>
    </StrictMode>,
  );
}
