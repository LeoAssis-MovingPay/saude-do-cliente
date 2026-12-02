import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { Layout } from './componentes/Layout';
import { Cadastro } from './paginas/Cadastro';
import { Empresa } from './paginas/Empresa';
import { Empresas } from './paginas/Empresas';
import { EntradaClientes } from './paginas/EntradaClientes';
import { Lancar } from './paginas/Lancar';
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
      { path: '/empresas/:id', element: <Empresa /> },
      { path: '/usuarios', element: <Usuarios /> },
      { path: '/usuarios/:id', element: <Usuario /> },
      { path: '/tickets', element: <Tickets /> },
      { path: '/sugestoes', element: <Sugestoes /> },
      { path: '/lancar', element: <Lancar /> },
      { path: '/tpv', element: <Tpv /> },
      { path: '/cadastro', element: <Cadastro /> },
      { path: '/entrada', element: <EntradaClientes /> },
      { path: '/sobre', element: <Sobre /> },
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
