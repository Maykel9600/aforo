/** Botón para traer la página siguiente de una lista. */
export function More({
  query,
}: {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
}) {
  if (!query.hasNextPage) return null;
  return (
    <button
      type="button"
      className="btn btn-quiet mt-6"
      disabled={query.isFetchingNextPage}
      onClick={() => {
        query.fetchNextPage();
      }}
    >
      {query.isFetchingNextPage ? 'Cargando…' : 'Mostrar más'}
    </button>
  );
}
