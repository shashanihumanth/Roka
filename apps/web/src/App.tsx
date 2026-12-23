import { Navigate, Route, Routes } from 'react-router-dom';
import { CalendarScreen } from './screens/CalendarScreen';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<CalendarScreen />} />
      <Route path="/week" element={<CalendarScreen />} />
      <Route path="/week/:date" element={<CalendarScreen />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
