import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, BookPlus, Library, MonitorPlay, Plus } from "lucide-react";
import { apiGet, apiList, apiPost, qs, RequestError } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatNumber } from "../../lib/utils";
import type { LibraryBook } from "../../types";

const availabilityTone: Record<
  string,
  "success" | "info" | "warning" | "neutral" | "gold"
> = {
  "Physical Only": "info",
  "Digital Available": "brand" as never,
  "Physical and Digital": "success",
  "Reference Only": "gold",
  "Currently Unavailable": "neutral",
};

export default function Catalogue() {
  const { user, isAdmin } = useAuth();
  const canManage = isAdmin || user?.role === "LIBRARIAN";
  const isStudent = user?.role === "STUDENT";
  const { push } = useToast();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [detail, setDetail] = useState<LibraryBook | null>(null);

  const { data: categories } = useQuery({
    queryKey: ["library", "categories"],
    queryFn: () =>
      apiGet<{ id: string; name: string }[]>("/library/categories"),
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["library", "books", page, search, categoryId],
    queryFn: () =>
      apiList<LibraryBook>(
        `/library/books${qs({ page, pageSize: 24, search, categoryId })}`,
      ),
  });

  const requestBook = useMutation({
    mutationFn: (bookId: string) => apiPost("/library/requests", { bookId }),
    onSuccess: () => {
      push("Borrowing request submitted. The librarian will review it.");
      void queryClient.invalidateQueries({ queryKey: ["library"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not submit the request",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Library"
        title="Library catalogue"
        description="Search the collection and check availability of physical and digital resources."
        actions={
          canManage && (
            <Button icon={<Plus size={16} />} onClick={() => setAddOpen(true)}>
              Add title
            </Button>
          )
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search title, author, ISBN…"
            className="w-full sm:w-72"
          />
          <Select
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-44"
          >
            <option value="">All categories</option>
            {categories?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <span className="ml-auto text-2xs text-ink-muted">
            {data ? `${formatNumber(data.meta.total)} titles` : ""}
          </span>
        </div>

        {isLoading ? (
          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton h-40" />
            ))}
          </div>
        ) : error ? (
          <ErrorState
            message="Could not load the catalogue."
            onRetry={() => void refetch()}
          />
        ) : !data?.data.length ? (
          <EmptyState
            title="No titles found"
            message={
              search
                ? "Try a different search term."
                : "The catalogue is empty. Add your first title to get started."
            }
            illustration="books"
            action={
              canManage ? (
                <Button
                  size="sm"
                  icon={<BookPlus size={14} />}
                  onClick={() => setAddOpen(true)}
                >
                  Add title
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {data.data.map((book) => (
                <button
                  key={book.id}
                  onClick={() => setDetail(book)}
                  className="group flex flex-col rounded-xl border border-line bg-surface p-3.5 text-left transition hover:border-brand/30 hover:shadow-lift"
                >
                  <div className="mb-3 flex h-24 items-center justify-center rounded-lg bg-gradient-to-br from-brand-soft to-canvas">
                    {book.coverImageUrl ? (
                      <img
                        src={book.coverImageUrl}
                        alt=""
                        className="h-full w-full rounded-lg object-cover"
                      />
                    ) : (
                      <BookOpen size={28} className="text-brand/40" />
                    )}
                  </div>
                  <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-ink">
                    {book.title}
                  </p>
                  <p className="mt-0.5 truncate text-2xs text-ink-muted">
                    {book.authors}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <Badge
                      tone={
                        availabilityTone[book.availabilityLabel] ?? "neutral"
                      }
                    >
                      {book.availabilityLabel}
                    </Badge>
                    {book.totalCopies > 0 && (
                      <span className="text-2xs text-ink-faint">
                        {book.availableCopies}/{book.totalCopies} available
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
            <Pagination
              page={data.meta.page}
              totalPages={data.meta.totalPages}
              total={data.meta.total}
              pageSize={data.meta.pageSize}
              onPage={setPage}
            />
          </>
        )}
      </Card>

      <BookDetail
        book={detail}
        onClose={() => setDetail(null)}
        canRequest={isStudent}
        onRequest={(id) => requestBook.mutate(id)}
        requesting={requestBook.isPending}
      />

      {canManage && (
        <AddBookModal
          open={addOpen}
          onClose={() => setAddOpen(false)}
          categories={categories ?? []}
        />
      )}
    </div>
  );
}

function BookDetail({
  book,
  onClose,
  canRequest,
  onRequest,
  requesting,
}: {
  book: LibraryBook | null;
  onClose: () => void;
  canRequest: boolean;
  onRequest: (id: string) => void;
  requesting: boolean;
}) {
  const { data } = useQuery({
    queryKey: ["library", "book", book?.id],
    queryFn: () =>
      apiGet<
        LibraryBook & {
          copies: {
            id: string;
            copyCode: string;
            status: string;
            shelfLocation?: string;
          }[];
        }
      >(`/library/books/${book!.id}`),
    enabled: !!book,
  });

  return (
    <Modal
      open={!!book}
      onClose={onClose}
      title={book?.title ?? ""}
      description={book?.authors}
      size="md"
    >
      {book && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="brand">{book.availabilityLabel}</Badge>
            {book.category && (
              <Badge tone="neutral">{book.category.name}</Badge>
            )}
            {book.isbn && <Badge tone="neutral">ISBN {book.isbn}</Badge>}
            {book.publicationYear && (
              <Badge tone="neutral">{book.publicationYear}</Badge>
            )}
          </div>

          {book.description && (
            <p className="text-[13px] leading-relaxed text-ink-muted">
              {book.description}
            </p>
          )}

          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            <div>
              <dt className="text-2xs font-semibold uppercase text-ink-faint">
                Catalogue code
              </dt>
              <dd className="font-mono text-xs">{book.catalogCode}</dd>
            </div>
            <div>
              <dt className="text-2xs font-semibold uppercase text-ink-faint">
                Language
              </dt>
              <dd>{book.language}</dd>
            </div>
            <div>
              <dt className="text-2xs font-semibold uppercase text-ink-faint">
                Publisher
              </dt>
              <dd>{book.publisher ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-2xs font-semibold uppercase text-ink-faint">
                Copies
              </dt>
              <dd>
                {book.availableCopies} of {book.totalCopies} available
              </dd>
            </div>
          </dl>

          {data?.copies?.length ? (
            <div>
              <p className="mb-1.5 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Physical copies
              </p>
              <div className="max-h-40 overflow-y-auto rounded-lg border border-line">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Copy</th>
                      <th>Shelf</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.copies.map((c) => (
                      <tr key={c.id}>
                        <td className="font-mono text-2xs">{c.copyCode}</td>
                        <td className="text-2xs">{c.shelfLocation ?? "—"}</td>
                        <td>
                          <Badge
                            tone={
                              c.status === "AVAILABLE"
                                ? "success"
                                : c.status === "ON_LOAN"
                                  ? "info"
                                  : "neutral"
                            }
                          >
                            {c.status.replace("_", " ")}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {book.hasDigital && (
            <div className="flex items-center gap-2 rounded-lg border border-info/20 bg-info/5 px-3 py-2.5">
              <MonitorPlay size={16} className="text-info" />
              <p className="text-2xs text-info">
                A digital version is available in the online library.
              </p>
            </div>
          )}

          {canRequest && book.availableCopies > 0 && !book.isReferenceOnly && (
            <Button
              className="w-full"
              loading={requesting}
              onClick={() => onRequest(book.id)}
            >
              Request to borrow
            </Button>
          )}
          {book.isReferenceOnly && (
            <p className="rounded-lg bg-gold-soft px-3 py-2 text-2xs font-medium text-gold-deep">
              Reference only — available for use in the library.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

function AddBookModal({
  open,
  onClose,
  categories,
}: {
  open: boolean;
  onClose: () => void;
  categories: { id: string; name: string }[];
}) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    title: "",
    authors: "",
    isbn: "",
    publisher: "",
    publicationYear: "",
    categoryId: "",
    description: "",
    copies: "1",
    shelfLocation: "",
    resourceType: "PHYSICAL",
  });
  const [error, setError] = useState("");

  const set =
    (k: keyof typeof form) =>
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiPost("/library/books", {
        title: form.title,
        authors: form.authors,
        isbn: form.isbn || undefined,
        publisher: form.publisher || undefined,
        publicationYear: form.publicationYear
          ? Number(form.publicationYear)
          : undefined,
        categoryId: form.categoryId || undefined,
        description: form.description || undefined,
        copies: Number(form.copies) || 0,
        shelfLocation: form.shelfLocation || undefined,
        resourceType: form.resourceType,
      });
      push("Title added to the catalogue");
      void queryClient.invalidateQueries({ queryKey: ["library"] });
      onClose();
      setForm({
        title: "",
        authors: "",
        isbn: "",
        publisher: "",
        publicationYear: "",
        categoryId: "",
        description: "",
        copies: "1",
        shelfLocation: "",
        resourceType: "PHYSICAL",
      });
    } catch (err) {
      setError(
        err instanceof RequestError ? err.message : "Could not add the title",
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a catalogue title"
      description="Physical copies are created automatically with unique copy codes."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Add title</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-3.5 sm:grid-cols-2">
        <Field label="Title" required className="sm:col-span-2">
          <Input value={form.title} onChange={set("title")} required />
        </Field>
        <Field label="Author(s)" required>
          <Input value={form.authors} onChange={set("authors")} required />
        </Field>
        <Field label="ISBN">
          <Input value={form.isbn} onChange={set("isbn")} />
        </Field>
        <Field label="Publisher">
          <Input value={form.publisher} onChange={set("publisher")} />
        </Field>
        <Field label="Publication year">
          <Input
            type="number"
            value={form.publicationYear}
            onChange={set("publicationYear")}
          />
        </Field>
        <Field label="Category">
          <Select value={form.categoryId} onChange={set("categoryId")}>
            <option value="">Uncategorised</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Resource type">
          <Select value={form.resourceType} onChange={set("resourceType")}>
            <option value="PHYSICAL">Physical</option>
            <option value="DIGITAL">Digital</option>
            <option value="BOTH">Physical and digital</option>
            <option value="REFERENCE">Reference only</option>
          </Select>
        </Field>
        <Field label="Number of copies">
          <Input
            type="number"
            min={0}
            value={form.copies}
            onChange={set("copies")}
          />
        </Field>
        <Field label="Shelf location">
          <Input
            value={form.shelfLocation}
            onChange={set("shelfLocation")}
            placeholder="A-01"
          />
        </Field>
        <Field label="Description" className="sm:col-span-2">
          <Textarea
            value={form.description}
            onChange={set("description")}
            rows={3}
          />
        </Field>
        {error && (
          <p className="sm:col-span-2 text-xs font-medium text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
