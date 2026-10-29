const COLORS: Record<string, string> = {
  submitted: 'bg-yellow-100 text-yellow-800',
  processing: 'bg-blue-100 text-blue-800',
  ready: 'bg-green-100 text-green-800',
  failed: 'bg-red-100 text-red-800'
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`px-2 py-0.5 inline-flex text-xs leading-5 font-semibold rounded-full ${COLORS[status] || 'bg-gray-100 text-gray-800'}`}>
      {status}
    </span>
  );
}
