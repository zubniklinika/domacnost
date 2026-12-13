import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="max-w-lg mx-auto p-6 mt-16 card-pad text-center">
        <div className="text-[20px] font-semibold">Něco se pokazilo</div>
        <p className="text-ios-gray mt-2 text-[14px]">Vaše data jsou uložena v databázi zařízení a nebyla dotčena. Zkuste stránku obnovit.</p>
        <pre className="text-left text-[12px] bg-ios-gray6 rounded-xl p-3 mt-4 overflow-auto">{this.state.error.message}</pre>
        <div className="flex gap-2 justify-center mt-4">
          <button className="btn-secondary" onClick={() => { location.hash = '#/'; location.reload(); }}>Na přehled</button>
          <button className="btn-primary" onClick={() => location.reload()}>Obnovit</button>
        </div>
      </div>
    );
  }
}
