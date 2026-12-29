import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';

function resolveRoute(pathname: string): 'landing' | 'login' | 'app' {
  if (pathname === '/login' || pathname.startsWith('/login/')) return 'login';
  if (pathname === '/app' || pathname.startsWith('/app/')) return 'app';
  return 'landing';
}

function setRobotsMeta(noindex: boolean) {
  let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'robots';
    document.head.appendChild(meta);
  }
  meta.content = noindex ? 'noindex,nofollow' : 'index,follow';
}

function RootRouter() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  const navigate = useCallback((to: string, replace = false) => {
    if (window.location.pathname !== to) {
      if (replace) window.history.replaceState({}, '', to);
      else window.history.pushState({}, '', to);
    }
    setPathname(to);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const route = resolveRoute(pathname);

  useEffect(() => {
    setRobotsMeta(route !== 'landing');
    if (route === 'landing') {
      document.title = 'MEMET SEO TOOLS — Own the Search. Dominate Organic Growth.';
    } else if (route === 'login') {
      document.title = 'Login Workspace — MEMET SEO TOOLS';
    } else if (route === 'app') {
      document.title = 'Dashboard — MEMET SEO TOOLS';
    }
  }, [route]);

  if (route === 'login') {
    return (
      <LoginPage
        initialNotice={loginNotice}
        onNavigateHome={() => {
          setLoginNotice(null);
          navigate('/');
        }}
        onSuccess={() => {
          setLoginNotice(null);
          navigate('/app', true);
        }}
      />
    );
  }

  if (route === 'app') {
    return (
      <DashboardPage
        onNavigateHome={() => navigate('/')}
        onRequireLogin={(notice) => {
          setLoginNotice(notice || null);
          navigate('/login', true);
        }}
      />
    );
  }

  return <App onNavigateLogin={() => { setLoginNotice(null); navigate('/login'); }} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootRouter />
  </StrictMode>
);
