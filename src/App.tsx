import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { UIProvider } from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';
import Dashboard from './pages/Dashboard';
import InventoryList from './pages/inventory/InventoryList';
import ItemDetail from './pages/inventory/ItemDetail';
import ItemForm from './pages/inventory/ItemForm';
import Rooms from './pages/rooms/Rooms';
import RoomDetail from './pages/rooms/RoomDetail';
import Categories from './pages/Categories';
import Maintenance from './pages/maintenance/Maintenance';
import TaskDetail from './pages/maintenance/TaskDetail';
import TaskForm from './pages/maintenance/TaskForm';
import Areas from './pages/maintenance/Areas';
import SeasonChecklist from './pages/maintenance/Seasons';
import Services from './pages/service/Services';
import ServiceDetail from './pages/service/ServiceDetail';
import ServiceForm from './pages/service/ServiceForm';
import Contacts from './pages/service/Contacts';
import ContactDetail from './pages/service/ContactDetail';
import Documents from './pages/Documents';
import Stats from './pages/Stats';
import SearchPage from './pages/Search';
import QrLabels from './pages/QrLabels';
import Settings from './pages/Settings';
import ArchivePage from './pages/Archive';
import BuyerLists from './pages/buyer/BuyerLists';
import BuyerDetail from './pages/buyer/BuyerDetail';

// HashRouter: funguje na GitHub Pages bez serverových přesměrování a offline.
export default function App() {
  return (
    <UIProvider>
      <ErrorBoundary>
        <HashRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              <Route path="inventar" element={<InventoryList />} />
              <Route path="inventar/nova" element={<ItemForm />} />
              <Route path="inventar/:id" element={<ItemDetail />} />
              <Route path="inventar/:id/upravit" element={<ItemForm />} />
              <Route path="i/:id" element={<ItemDetail />} />{/* krátká adresa pro QR kódy */}
              <Route path="mistnosti" element={<Rooms />} />
              <Route path="mistnosti/:id" element={<RoomDetail />} />
              <Route path="kategorie" element={<Categories />} />
              <Route path="udrzba" element={<Maintenance />} />
              <Route path="udrzba/novy" element={<TaskForm />} />
              <Route path="udrzba/oblasti" element={<Areas />} />
              <Route path="udrzba/sezona/:key" element={<SeasonChecklist />} />
              <Route path="udrzba/:id" element={<TaskDetail />} />
              <Route path="udrzba/:id/upravit" element={<TaskForm />} />
              <Route path="servis" element={<Services />} />
              <Route path="servis/novy" element={<ServiceForm />} />
              <Route path="servis/firmy" element={<Contacts />} />
              <Route path="servis/firmy/:id" element={<ContactDetail />} />
              <Route path="servis/:id" element={<ServiceDetail />} />
              <Route path="servis/:id/upravit" element={<ServiceForm />} />
              <Route path="dokumenty" element={<Documents />} />
              <Route path="statistiky" element={<Stats />} />
              <Route path="hledat" element={<SearchPage />} />
              <Route path="qr" element={<QrLabels />} />
              <Route path="nastaveni" element={<Settings />} />
              <Route path="archiv" element={<ArchivePage />} />
              <Route path="kupci" element={<BuyerLists />} />
              <Route path="kupci/:id" element={<BuyerDetail />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </HashRouter>
      </ErrorBoundary>
    </UIProvider>
  );
}
