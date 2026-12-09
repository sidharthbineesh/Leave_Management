import { useSelector } from "react-redux";
import Login from "./components/Login";
import Dashboard from "./components/Dashboard";
import AdminDashboard from "./components/AdminDashboard";
import "./App.css";

function App() {
  const currentUser = useSelector((state) => state.leaves.currentUser);
  let content = <Login />;
  if (currentUser) {
    content = currentUser.role === "admin" ? <AdminDashboard /> : <Dashboard />;
  }
  return <main className="app-shell">
    {content}
  </main>
}

export default App;