import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { BolaTema } from './componentes/BolaTema';
import { Layout, LeituraParaVisualizacao, SoAdmin } from './componentes/Layout';
import { Cadastro } from './paginas/Cadastro';
import { Empresa } from './paginas/Empresa';
import { Empresas } from './paginas/Empresas';
import { EntradaClientes } from './paginas/EntradaClientes';
import { Gerencia } from './paginas/Gerencia';
import { Lancar } from './paginas/Lancar';
import { Logs } from './paginas/Logs';
import { MinhaConta } from './paginas/MinhaConta';
import { Registradora } from './paginas/Registradora';
import { RegrasSaude } from './paginas/RegrasSaude';
import { SaudeFonte } from './paginas/SaudeFonte';
import { Sobre } from './paginas/Sobre';
import { Sugestoes } from './paginas/Sugestoes';
import { Tickets } from './paginas/Tickets';
import { Tpv } from './paginas/Tpv';
import { UrsEmpresa } from './paginas/UrsEmpresa';
import { Usuario } from './paginas/Usuario';
import { Usuarios } from './paginas/Usuarios';
import { VisaoGeral } from './paginas/VisaoGeral';
import { Demanda } from './paginas/suporte/Demanda';
import { Fila } from './paginas/suporte/Fila';
import { Impedimentos } from './paginas/suporte/Impedimentos';
import { Massa } from './paginas/suporte/Massa';
import { MeuDia } from './paginas/suporte/MeuDia';
import { Regras } from './paginas/suporte/Regras';
import { SemResposta } from './paginas/suporte/SemResposta';
import { Triagem } from './paginas/suporte/Triagem';
import './estilos/tema.css';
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
      { path: '/empresas/:id/registradora', element: <UrsEmpresa /> },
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
      { path: '/tpv', element: <Tpv /> },
      { path: '/registradora', element: <Registradora /> },
      {
        path: '/regras',
        element: (
          <SoAdmin>
            <RegrasSaude />
          </SoAdmin>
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
      { path: '/logs', element: <Logs key="saude" painel="saude" /> },
      { path: '/logs/:fonte', element: <SaudeFonte /> },
      { path: '/sobre', element: <Sobre /> },
      // modo Suporte (o menu troca quando a rota começa com /suporte)
      { path: '/suporte', element: <Fila /> },
      { path: '/suporte/meu-dia', element: <MeuDia /> },
      { path: '/suporte/sem-resposta', element: <SemResposta /> },
      { path: '/suporte/massa', element: <Massa /> },
      { path: '/suporte/triagem', element: <Triagem /> },
      { path: '/suporte/demandas/:id', element: <Demanda /> },
      { path: '/suporte/logs', element: <Logs key="suporte" painel="suporte" /> },
      { path: '/suporte/regras', element: <Regras /> },
      { path: '/suporte/impedimentos', element: <Impedimentos /> },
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
        <BolaTema />
      </QueryClientProvider>
    </StrictMode>,
  );
}
