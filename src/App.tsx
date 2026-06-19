import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Landing from './pages/Landing';
import Connect from './pages/Connect';
import Setup from './pages/Setup';
import Confirmed from './pages/Confirmed';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/connect" element={<Connect />} />
        <Route path="/setup" element={<Setup />} />
        <Route path="/confirmed" element={<Confirmed />} />
      </Routes>
    </BrowserRouter>
  );
}
