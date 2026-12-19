import { Navigate, Route, Routes } from 'react-router-dom';
import Landing from './features/public/Landing';
import BookingFlow from './features/public/BookingFlow';
import PatientCancel from './features/public/PatientCancel';
import PatientConfirm from './features/public/PatientConfirm';
import AdminLogin from './features/admin/AdminLogin';
import AdminShell from './features/admin/AdminShell';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/turno" element={<BookingFlow />} />
      <Route path="/turno/cancelar" element={<PatientCancel />} />
      <Route path="/turno/confirmar" element={<PatientConfirm />} />
      <Route path="/panel/ingresar" element={<AdminLogin />} />
      <Route path="/panel/*" element={<AdminShell />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
