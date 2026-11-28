import React, { useEffect, useState } from 'react';
import { AdminPortal } from './pages/AdminPortal.tsx';
import { ClientPortal } from './pages/ClientPortal.tsx';

function getPortalRoute(): 'client' | 'admin' {
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'client';
}

export const App: React.FC = () => {
  const [route, setRoute] = useState<'client' | 'admin'>(getPortalRoute);

  useEffect(() => {
    const onPopState = () => setRoute(getPortalRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (target: 'client' | 'admin') => {
    const path = target === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoute(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (route === 'admin') {
    return <AdminPortal onNavigateClient={() => navigate('client')} />;
  }
  return <ClientPortal onNavigateAdmin={() => navigate('admin')} />;
};

export default App;
