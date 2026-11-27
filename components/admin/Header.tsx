const Header = ({ title, subtitle }: { title: string; subtitle: string }) => (
  <header className="admin-header">
    <div>
      <h1 className="text-2xl font-semibold text-dark-400">{title}</h1>
      <p className="text-base text-slate-500">{subtitle}</p>
    </div>
  </header>
);
export default Header;
