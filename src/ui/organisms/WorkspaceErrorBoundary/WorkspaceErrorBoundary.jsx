import React, { Component } from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import './WorkspaceErrorBoundary.css';

/** Local recovery keeps parent controllers mounted and restores text fields in memory. */
export class WorkspaceErrorBoundary extends Component {
  state = { failed: false, reloading: false, attempt: 0 };
  drafts = new Map();
  container = null;
  frame = null;

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error) {
    if (this.props.onRecoverError?.(error)) {
      this.setState({ reloading: true });
      return;
    }
    // Do not display/log exception text: editors may contain private prompts or credentials.
    this.props.onError?.();
  }

  componentDidMount() {
    if (this.props.listenForChunkErrors) window.addEventListener('vite:preloadError', this.chunkError);
  }

  componentDidUpdate(previousProps) {
    if (previousProps.resetKey !== this.props.resetKey) {
      this.drafts.clear();
      if (this.state.failed) this.setState({ failed: false, reloading: false });
    }
  }

  componentWillUnmount() {
    window.removeEventListener('vite:preloadError', this.chunkError);
    if (this.frame !== null) cancelAnimationFrame(this.frame);
  }

  chunkError = (event) => {
    event.preventDefault();
    this.setState({ failed: true, reloading: Boolean(this.props.onRecoverError?.(event.payload)) });
  };

  fields = () => Array.from(this.container?.querySelectorAll('input, textarea, select, [contenteditable="true"]') || []);

  capture = (event) => {
    const field = event.target;
    if (!field?.matches?.('input, textarea, select, [contenteditable="true"]') || ['password', 'file'].includes(field.type)) return;
    const index = this.fields().indexOf(field);
    this.drafts.set(index, { value: field.isContentEditable ? field.textContent : field.value, checked: field.checked });
  };

  retry = () => {
    this.setState((state) => ({ failed: false, reloading: false, attempt: state.attempt + 1 }), () => {
      this.frame = requestAnimationFrame(() => {
        this.frame = null;
        this.fields().forEach((field, index) => {
          const draft = this.drafts.get(index);
          if (!draft || ['password', 'file'].includes(field.type)) return;
          if (field.isContentEditable) field.textContent = draft.value;
          else {
            const property = ['checkbox', 'radio'].includes(field.type) ? 'checked' : 'value';
            const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), property)?.set;
            setter?.call(field, property === 'checked' ? draft.checked : draft.value);
          }
          field.dispatchEvent(new Event('input', { bubbles: true }));
          field.dispatchEvent(new Event('change', { bubbles: true }));
        });
      });
    });
  };

  render() {
    const { label = 'Workspace', children } = this.props;
    return <div className="bb-workspace-boundary" ref={(node) => { this.container = node; }}
      onInputCapture={this.capture} onChangeCapture={this.capture}>
      {this.state.reloading ? <p role="status">Refreshing application…</p> : this.state.failed ? <section className="bb-workspace-recovery" role="alert">
        <h2>{label} could not be displayed</h2>
        <p>The other areas remain available. Retry this area without reloading the page.</p>
        <p>Text drafts are kept in this tab. File selections and unsaved rich formatting may need to be restored.</p>
        <Button onClick={this.retry}>Retry {label}</Button>
      </section> : <React.Fragment key={this.state.attempt}>{children}</React.Fragment>}
    </div>;
  }
}