import { Navigate, Route, Routes } from 'react-router-dom';
import { CalendarScreen } from './screens/CalendarScreen';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<CalendarScreen />} />
      <Route path="/day" element={<CalendarScreen />} />
      <Route path="/day/:date" element={<CalendarScreen />} />
      <Route path="/week" element={<CalendarScreen />} />
      <Route path="/week/:date" element={<CalendarScreen />} />
      <Route path="/month" element={<CalendarScreen />} />
      <Route path="/month/:month" element={<CalendarScreen />} />
      <Route path="/agenda" element={<CalendarScreen />} />
      <Route path="/agenda/:date" element={<CalendarScreen />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
