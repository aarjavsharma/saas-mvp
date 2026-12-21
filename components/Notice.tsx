export default function Notice({ error }: { error?: string }) {
  return error ? <p role="alert" className="error">{error}</p> : null;
}
