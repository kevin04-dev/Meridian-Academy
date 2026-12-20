import {
  Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import {
  addDays,
  asyncHandler,
  getPagination,
  ok,
  paginated,
  parse,
  round2,
  todayUtc,
  param,
  queryString,
} from "../lib/http.js";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notify, notifyMany } from "../lib/notify.js";
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const LIBRARY_STAFF = allowRoles("ADMINISTRATOR", "LIBRARIAN");
const LIBRARY_VIEW = allowRoles(
  "ADMINISTRATOR",
  "LIBRARIAN",
  "PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
);

async function settings() {
  return (
    (await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    })) ?? {
      libraryLoanDays: 14,
      libraryMaxActiveLoans: 3,
      libraryMaxRenewals: 1,
      libraryFinePerDay: 0,
      libraryFineEnabled: false,
    }
  );
}

/** Marks loans past their due date as OVERDUE. Called on read paths. */
async function refreshOverdue() {
  await prisma.libraryLoan.updateMany({
    where: { status: "ON_LOAN", dueAt: { lt: todayUtc() } },
    data: { status: "OVERDUE" },
  });
}

// ---------------------------------------------------------------- Categories
router.get(
  "/categories",
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.bookCategory.findMany({
        orderBy: { name: "asc" },
        include: { _count: { select: { books: true } } },
      }),
    );
  }),
);

router.post(
  "/categories",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ name: z.string().min(2), description: z.string().optional() }),
      req.body,
    );
    ok(res, await prisma.bookCategory.create({ data: body }), 201);
  }),
);

// ---------------------------------------------------------------- Catalog
router.get(
  "/books",
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const categoryId = req.query.categoryId
      ? queryString(req, 'categoryId')
      : undefined;
    const subjectId = req.query.subjectId
      ? queryString(req, 'subjectId')
      : undefined;
    const resourceType = req.query.resourceType
      ? queryString(req, 'resourceType')
      : undefined;

    const where = {
      isArchived: false,
      ...(categoryId ? { categoryId } : {}),
      ...(subjectId ? { subjectId } : {}),
      ...(resourceType ? { resourceType: resourceType as never } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              { authors: { contains: search, mode: "insensitive" as const } },
              { isbn: { contains: search } },
              {
                catalogCode: { contains: search, mode: "insensitive" as const },
              },
              { keywords: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [books, total] = await Promise.all([
      prisma.libraryBook.findMany({
        where,
        skip,
        take,
        orderBy: { title: "asc" },
        include: {
          category: { select: { id: true, name: true } },
          _count: { select: { copies: true, digitalResources: true } },
          copies: { select: { status: true } },
          digitalResources: {
            where: { status: "PUBLISHED" },
            select: { id: true, format: true, accessPolicy: true },
          },
        },
      }),
      prisma.libraryBook.count({ where }),
    ]);

    const data = books.map((b) => ({
      ...b,
      availableCopies: b.copies.filter((c) => c.status === "AVAILABLE").length,
      totalCopies: b.copies.length,
      hasDigital: b.digitalResources.length > 0,
      availabilityLabel:
        b.resourceType === "REFERENCE" || b.isReferenceOnly
          ? "Reference Only"
          : b.copies.length === 0 && b.digitalResources.length > 0
            ? "Digital Available"
            : b.copies.length > 0 && b.digitalResources.length > 0
              ? "Physical and Digital"
              : b.copies.length > 0
                ? "Physical Only"
                : "Currently Unavailable",
      copies: undefined,
    }));
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/books/:id",
  asyncHandler(async (req, res) => {
    const book = await prisma.libraryBook.findUnique({
      where: { id: param(req, 'id') },
      include: {
        category: true,
        copies: { orderBy: { copyCode: "asc" } },
        digitalResources: {
          where:
            isAdmin(req) || req.user!.role === "LIBRARIAN"
              ? {}
              : { status: "PUBLISHED" },
          select: {
            id: true,
            title: true,
            format: true,
            accessPolicy: true,
            status: true,
            downloadAllowed: true,
            coverImageUrl: true,
          },
        },
        _count: { select: { loans: true, reservations: true } },
      },
    });
    if (!book) throw notFound("Book not found");
    ok(res, book);
  }),
);

router.post(
  "/books",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(1),
        authors: z.string().min(1),
        isbn: z.string().optional(),
        publisher: z.string().optional(),
        publicationYear: z.number().int().optional(),
        edition: z.string().optional(),
        subjectId: z.string().optional(),
        categoryId: z.string().optional(),
        language: z.string().optional(),
        description: z.string().optional(),
        coverImageUrl: z.string().optional(),
        keywords: z.string().optional(),
        resourceType: z
          .enum(["PHYSICAL", "DIGITAL", "BOTH", "REFERENCE"])
          .default("PHYSICAL"),
        isReferenceOnly: z.boolean().optional(),
        catalogCode: z.string().optional(),
        copies: z.number().int().min(0).max(500).optional(),
        shelfLocation: z.string().optional(),
      }),
      req.body,
    );

    const catalogCode =
      body.catalogCode ?? `LIB-${Date.now().toString(36).toUpperCase()}`;
    const book = await prisma.$transaction(async (tx) => {
      const created = await tx.libraryBook.create({
        data: {
          catalogCode,
          title: body.title,
          authors: body.authors,
          isbn: body.isbn,
          publisher: body.publisher,
          publicationYear: body.publicationYear,
          edition: body.edition,
          subjectId: body.subjectId,
          categoryId: body.categoryId,
          language: body.language ?? "English",
          description: body.description,
          coverImageUrl: body.coverImageUrl,
          keywords: body.keywords,
          resourceType: body.resourceType,
          isReferenceOnly:
            body.isReferenceOnly ?? body.resourceType === "REFERENCE",
        },
      });
      const count = body.copies ?? 0;
      for (let i = 1; i <= count; i++) {
        const copy = await tx.bookCopy.create({
          data: {
            bookId: created.id,
            copyCode: `${catalogCode}-C${String(i).padStart(2, "0")}`,
            shelfLocation: body.shelfLocation,
          },
        });
        await tx.libraryInventoryTransaction.create({
          data: { copyId: copy.id, action: "ACQUIRED", actorId: req.user!.id },
        });
      }
      return created;
    });

    await audit(req, {
      action: "LIBRARY_BOOK_CREATED",
      entityType: "LibraryBook",
      entityId: book.id,
      metadata: { copies: body.copies ?? 0 },
    });
    ok(res, book, 201);
  }),
);

router.patch(
  "/books/:id",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(1).optional(),
        authors: z.string().min(1).optional(),
        isbn: z.string().nullable().optional(),
        publisher: z.string().nullable().optional(),
        publicationYear: z.number().int().nullable().optional(),
        edition: z.string().nullable().optional(),
        subjectId: z.string().nullable().optional(),
        categoryId: z.string().nullable().optional(),
        language: z.string().optional(),
        description: z.string().nullable().optional(),
        coverImageUrl: z.string().nullable().optional(),
        keywords: z.string().nullable().optional(),
        resourceType: z
          .enum(["PHYSICAL", "DIGITAL", "BOTH", "REFERENCE"])
          .optional(),
        isReferenceOnly: z.boolean().optional(),
        isArchived: z.boolean().optional(),
      }),
      req.body,
    );
    const book = await prisma.libraryBook.update({
      where: { id: param(req, 'id') },
      data: body,
    });
    await audit(req, {
      action: "LIBRARY_BOOK_UPDATED",
      entityType: "LibraryBook",
      entityId: book.id,
    });
    ok(res, book);
  }),
);

// ---------------------------------------------------------------- Copies
router.post(
  "/books/:id/copies",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        count: z.number().int().min(1).max(100).default(1),
        shelfLocation: z.string().optional(),
        condition: z
          .enum(["NEW", "GOOD", "FAIR", "POOR", "DAMAGED"])
          .optional(),
      }),
      req.body,
    );
    const book = await prisma.libraryBook.findUnique({
      where: { id: param(req, 'id') },
      include: { copies: true },
    });
    if (!book) throw notFound("Book not found");

    const start = book.copies.length + 1;
    const created = await prisma.$transaction(async (tx) => {
      const copies = [];
      for (let i = 0; i < body.count; i++) {
        const copy = await tx.bookCopy.create({
          data: {
            bookId: book.id,
            copyCode: `${book.catalogCode}-C${String(start + i).padStart(2, "0")}`,
            shelfLocation: body.shelfLocation,
            condition: body.condition ?? "GOOD",
          },
        });
        await tx.libraryInventoryTransaction.create({
          data: { copyId: copy.id, action: "ACQUIRED", actorId: req.user!.id },
        });
        copies.push(copy);
      }
      return copies;
    });
    await audit(req, {
      action: "LIBRARY_COPIES_ADDED",
      entityType: "LibraryBook",
      entityId: book.id,
      metadata: { count: body.count },
    });
    ok(res, created, 201);
  }),
);

router.patch(
  "/copies/:id",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        shelfLocation: z.string().nullable().optional(),
        condition: z
          .enum(["NEW", "GOOD", "FAIR", "POOR", "DAMAGED"])
          .optional(),
        status: z
          .enum([
            "AVAILABLE",
            "ON_LOAN",
            "RESERVED",
            "DAMAGED",
            "LOST",
            "WITHDRAWN",
          ])
          .optional(),
        notes: z.string().nullable().optional(),
      }),
      req.body,
    );
    const copy = await prisma.bookCopy.update({
      where: { id: param(req, 'id') },
      data: body,
    });
    if (body.status && ["DAMAGED", "LOST", "WITHDRAWN"].includes(body.status)) {
      await prisma.libraryInventoryTransaction.create({
        data: {
          copyId: copy.id,
          action: body.status as never,
          actorId: req.user!.id,
          notes: body.notes,
        },
      });
    }
    await audit(req, {
      action: "LIBRARY_COPY_UPDATED",
      entityType: "BookCopy",
      entityId: copy.id,
      metadata: body,
    });
    ok(res, copy);
  }),
);

// ---------------------------------------------------------------- Loans
router.get(
  "/loans",
  LIBRARY_VIEW,
  asyncHandler(async (req, res) => {
    await refreshOverdue();
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = req.query.status ? queryString(req, 'status') : undefined;
    const search = String(req.query.search ?? "").trim();

    const where = {
      ...(status ? { status: status as never } : {}),
      ...(search
        ? {
            OR: [
              {
                book: {
                  title: { contains: search, mode: "insensitive" as const },
                },
              },
              {
                borrower: {
                  admissionNumber: {
                    contains: search,
                    mode: "insensitive" as const,
                  },
                },
              },
              {
                borrower: {
                  firstName: { contains: search, mode: "insensitive" as const },
                },
              },
              {
                borrower: {
                  lastName: { contains: search, mode: "insensitive" as const },
                },
              },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.libraryLoan.findMany({
        where,
        skip,
        take,
        orderBy: { dueAt: "asc" },
        include: {
          book: { select: { id: true, title: true, authors: true } },
          copy: { select: { id: true, copyCode: true, shelfLocation: true } },
          borrower: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              admissionNumber: true,
              class: { select: { name: true } },
            },
          },
          issuedBy: { select: { name: true } },
          fine: true,
        },
      }),
      prisma.libraryLoan.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

/** Issue a book: assigns a specific available copy inside a transaction. */
router.post(
  "/loans",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        bookId: z.string(),
        studentId: z.string(),
        copyId: z.string().optional(),
        dueAt: z.coerce.date().optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const cfg = await settings();

    const book = await prisma.libraryBook.findUnique({
      where: { id: body.bookId },
    });
    if (!book) throw notFound("Book not found");
    if (book.isReferenceOnly || book.resourceType === "REFERENCE")
      throw badRequest("Reference-only books cannot be borrowed");

    const activeLoans = await prisma.libraryLoan.count({
      where: {
        borrowerId: body.studentId,
        status: { in: ["ON_LOAN", "OVERDUE"] },
      },
    });
    if (activeLoans >= cfg.libraryMaxActiveLoans) {
      throw conflict(
        `Borrower already has ${activeLoans} active loans (limit ${cfg.libraryMaxActiveLoans})`,
      );
    }

    const dueAt = body.dueAt ?? addDays(todayUtc(), cfg.libraryLoanDays);

    const loan = await prisma.$transaction(async (tx) => {
      // Lock the copy row to prevent double issuance under concurrency.
      const copy = body.copyId
        ? await tx.bookCopy.findUnique({ where: { id: body.copyId } })
        : await tx.bookCopy.findFirst({
            where: { bookId: book.id, status: "AVAILABLE" },
            orderBy: { copyCode: "asc" },
          });

      if (!copy) throw conflict("No physical copies are currently available");
      if (copy.bookId !== book.id)
        throw badRequest("The selected copy does not belong to this title");
      if (copy.status !== "AVAILABLE")
        throw conflict(
          `Copy ${copy.copyCode} is not available (status: ${copy.status})`,
        );

      const existing = await tx.libraryLoan.findFirst({
        where: { copyId: copy.id, status: { in: ["ON_LOAN", "OVERDUE"] } },
      });
      if (existing) throw conflict("This copy is already on loan");

      const updated = await tx.bookCopy.updateMany({
        where: { id: copy.id, status: "AVAILABLE" },
        data: { status: "ON_LOAN" },
      });
      if (updated.count === 0)
        throw conflict("This copy was just issued to another borrower");

      const created = await tx.libraryLoan.create({
        data: {
          copyId: copy.id,
          bookId: book.id,
          borrowerId: body.studentId,
          issuedById: req.user!.id,
          dueAt,
          notes: body.notes,
        },
        include: {
          book: { select: { title: true } },
          copy: { select: { copyCode: true } },
        },
      });
      await tx.libraryInventoryTransaction.create({
        data: { copyId: copy.id, action: "ISSUED", actorId: req.user!.id },
      });
      return created;
    });

    const student = await prisma.student.findUnique({
      where: { id: body.studentId },
      select: { userId: true },
    });
    if (student) {
      await notify({
        userId: student.userId,
        title: "Book issued",
        body: `"${loan.book.title}" (copy ${loan.copy.copyCode}) is due on ${dueAt.toDateString()}.`,
        type: "LIBRARY",
        link: "/student/library",
      });
    }

    await audit(req, {
      action: "LIBRARY_BOOK_ISSUED",
      entityType: "LibraryLoan",
      entityId: loan.id,
      metadata: { bookId: book.id, studentId: body.studentId },
    });
    ok(res, loan, 201);
  }),
);

/** Return a book. */
router.post(
  "/loans/:id/return",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        condition: z
          .enum(["NEW", "GOOD", "FAIR", "POOR", "DAMAGED"])
          .optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const cfg = await settings();

    const loan = await prisma.libraryLoan.findUnique({
      where: { id: param(req, 'id') },
      include: { book: true, copy: true },
    });
    if (!loan) throw notFound("Loan not found");
    if (loan.returnedAt) throw conflict("This loan has already been returned");

    const returnedAt = new Date();
    const daysLate = Math.max(
      0,
      Math.ceil((returnedAt.getTime() - loan.dueAt.getTime()) / 86400000),
    );
    const fineAmount =
      cfg.libraryFineEnabled && daysLate > 0
        ? round2(daysLate * cfg.libraryFinePerDay)
        : 0;

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.libraryLoan.update({
        where: { id: loan.id },
        data: {
          returnedAt,
          status: "RETURNED",
          notes: body.notes ?? loan.notes,
        },
      });
      await tx.bookCopy.update({
        where: { id: loan.copyId },
        data: {
          status: body.condition === "DAMAGED" ? "DAMAGED" : "AVAILABLE",
          condition: body.condition ?? loan.copy.condition,
        },
      });
      await tx.libraryInventoryTransaction.create({
        data: {
          copyId: loan.copyId,
          action: body.condition === "DAMAGED" ? "DAMAGED" : "RETURNED",
          actorId: req.user!.id,
          notes: body.notes,
        },
      });
      if (fineAmount > 0) {
        await tx.libraryFine.upsert({
          where: { loanId: loan.id },
          update: { amount: fineAmount },
          create: { loanId: loan.id, amount: fineAmount },
        });
      }
      // Promote the next reservation in the queue.
      const next = await tx.libraryReservation.findFirst({
        where: { bookId: loan.bookId, status: "WAITING" },
        orderBy: { queuePosition: "asc" },
      });
      if (next) {
        await tx.libraryReservation.update({
          where: { id: next.id },
          data: { status: "READY", expiresAt: addDays(new Date(), 3) },
        });
        const s = await tx.student.findUnique({
          where: { id: next.studentId },
          select: { userId: true },
        });
        if (s) {
          await tx.notification.create({
            data: {
              userId: s.userId,
              title: "Reserved book available",
              body: `"${loan.book.title}" is now available for collection.`,
              type: "LIBRARY",
              link: "/student/library",
            },
          });
        }
      }
      return updated;
    });

    const student = await prisma.student.findUnique({
      where: { id: loan.borrowerId },
      select: { userId: true },
    });
    if (student) {
      await notify({
        userId: student.userId,
        title: "Book returned",
        body: `"${loan.book.title}" was returned${fineAmount > 0 ? ` with a fine of ${fineAmount}` : ""}.`,
        type: "LIBRARY",
      });
    }

    await audit(req, {
      action: "LIBRARY_BOOK_RETURNED",
      entityType: "LibraryLoan",
      entityId: loan.id,
      metadata: { daysLate, fineAmount },
    });
    ok(res, { loan: result, daysLate, fineAmount });
  }),
);

router.post(
  "/loans/:id/lost",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const loan = await prisma.libraryLoan.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!loan) throw notFound("Loan not found");
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.libraryLoan.update({
        where: { id: loan.id },
        data: { status: "LOST", returnedAt: new Date() },
      });
      await tx.bookCopy.update({
        where: { id: loan.copyId },
        data: { status: "LOST" },
      });
      await tx.libraryInventoryTransaction.create({
        data: { copyId: loan.copyId, action: "LOST", actorId: req.user!.id },
      });
      return updated;
    });
    await audit(req, {
      action: "LIBRARY_BOOK_MARKED_LOST",
      entityType: "LibraryLoan",
      entityId: loan.id,
    });
    ok(res, result);
  }),
);

// ---------------------------------------------------------------- Renewals
router.post(
  "/loans/:id/renew",
  asyncHandler(async (req, res) => {
    const loan = await prisma.libraryLoan.findUnique({
      where: { id: param(req, 'id') },
      include: { borrower: { select: { userId: true } } },
    });
    if (!loan) throw notFound("Loan not found");
    if (
      !isAdmin(req) &&
      req.user!.role !== "LIBRARIAN" &&
      loan.borrower.userId !== req.user!.id
    ) {
      throw forbidden("You can only renew your own loans");
    }
    if (loan.returnedAt) throw conflict("This loan has already been returned");

    const cfg = await settings();
    if (loan.renewalsCount >= cfg.libraryMaxRenewals)
      throw conflict("Maximum renewals reached for this loan");

    const renewal = await prisma.libraryRenewal.create({
      data: {
        loanId: loan.id,
        requestedById: req.user!.id,
        previousDueAt: loan.dueAt,
        status: "PENDING",
      },
    });
    await audit(req, {
      action: "LIBRARY_RENEWAL_REQUESTED",
      entityType: "LibraryLoan",
      entityId: loan.id,
    });
    ok(res, renewal, 201);
  }),
);

router.post(
  "/renewals/:id/review",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ decision: z.enum(["APPROVED", "REJECTED"]) }),
      req.body,
    );
    const renewal = await prisma.libraryRenewal.findUnique({
      where: { id: param(req, 'id') },
      include: {
        loan: { include: { borrower: { select: { userId: true } } } },
      },
    });
    if (!renewal) throw notFound("Renewal not found");
    if (renewal.status !== "PENDING")
      throw conflict("This renewal has already been reviewed");

    const cfg = await settings();
    const newDueAt =
      body.decision === "APPROVED"
        ? addDays(renewal.loan.dueAt, cfg.libraryLoanDays)
        : null;

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.libraryRenewal.update({
        where: { id: renewal.id },
        data: {
          status: body.decision,
          newDueAt,
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
        },
      });
      if (body.decision === "APPROVED" && newDueAt) {
        await tx.libraryLoan.update({
          where: { id: renewal.loanId },
          data: {
            dueAt: newDueAt,
            renewalsCount: { increment: 1 },
            status: "ON_LOAN",
          },
        });
      }
      return updated;
    });

    await notify({
      userId: renewal.loan.borrower.userId,
      title:
        body.decision === "APPROVED" ? "Renewal approved" : "Renewal rejected",
      body:
        body.decision === "APPROVED"
          ? `Your loan is now due on ${newDueAt?.toDateString()}.`
          : "Your renewal request was not approved.",
      type: "LIBRARY",
    });
    await audit(req, {
      action: `LIBRARY_RENEWAL_${body.decision}`,
      entityType: "LibraryRenewal",
      entityId: renewal.id,
    });
    ok(res, result);
  }),
);

// ---------------------------------------------------------------- Borrow requests
router.get(
  "/requests",
  asyncHandler(async (req, res) => {
    const isStaff = isAdmin(req) || req.user!.role === "LIBRARIAN";
    const data = await prisma.borrowRequest.findMany({
      where: isStaff
        ? req.query.status
          ? { status: queryString(req, 'status') as never }
          : {}
        : { studentId: req.user!.studentId ?? "__none__" },
      orderBy: { createdAt: "desc" },
      include: {
        book: {
          select: { id: true, title: true, authors: true, catalogCode: true },
        },
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            class: { select: { name: true } },
          },
        },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/requests",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId)
      throw forbidden("Only students can request books");
    const body = parse(
      z.object({ bookId: z.string(), note: z.string().optional() }),
      req.body,
    );
    const book = await prisma.libraryBook.findUnique({
      where: { id: body.bookId },
    });
    if (!book) throw notFound("Book not found");
    if (book.isReferenceOnly)
      throw badRequest(
        "Reference-only books cannot be requested for borrowing",
      );

    const existing = await prisma.borrowRequest.findFirst({
      where: {
        bookId: body.bookId,
        studentId: req.user!.studentId,
        status: "PENDING",
      },
    });
    if (existing)
      throw conflict("You already have a pending request for this book");

    const request = await prisma.borrowRequest.create({
      data: {
        bookId: body.bookId,
        studentId: req.user!.studentId,
        note: body.note,
      },
      include: { book: { select: { title: true } } },
    });
    await audit(req, {
      action: "LIBRARY_BORROW_REQUESTED",
      entityType: "BorrowRequest",
      entityId: request.id,
    });
    ok(res, request, 201);
  }),
);

router.post(
  "/requests/:id/review",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        decision: z.enum(["APPROVED", "REJECTED"]),
        reason: z.string().optional(),
      }),
      req.body,
    );
    const request = await prisma.borrowRequest.findUnique({
      where: { id: param(req, 'id') },
      include: {
        book: { select: { title: true } },
        student: { select: { userId: true } },
      },
    });
    if (!request) throw notFound("Request not found");
    if (request.status !== "PENDING")
      throw conflict("This request has already been reviewed");

    const updated = await prisma.borrowRequest.update({
      where: { id: request.id },
      data: {
        status: body.decision,
        reviewedById: req.user!.id,
        reviewedAt: new Date(),
        rejectionReason: body.reason,
      },
    });
    await notify({
      userId: request.student.userId,
      title:
        body.decision === "APPROVED"
          ? "Borrowing request approved"
          : "Borrowing request rejected",
      body:
        body.decision === "APPROVED"
          ? `Your request for "${request.book.title}" was approved. Collect it from the library desk.`
          : `Your request for "${request.book.title}" was rejected${body.reason ? `: ${body.reason}` : "."}`,
      type: "LIBRARY",
      link: "/student/library",
    });
    await audit(req, {
      action: `LIBRARY_REQUEST_${body.decision}`,
      entityType: "BorrowRequest",
      entityId: request.id,
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- Reservations
router.post(
  "/reservations",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId)
      throw forbidden("Only students can reserve books");
    const body = parse(z.object({ bookId: z.string() }), req.body);
    const waiting = await prisma.libraryReservation.count({
      where: { bookId: body.bookId, status: "WAITING" },
    });
    const reservation = await prisma.libraryReservation.create({
      data: {
        bookId: body.bookId,
        studentId: req.user!.studentId,
        queuePosition: waiting + 1,
      },
    });
    await audit(req, {
      action: "LIBRARY_RESERVATION_CREATED",
      entityType: "LibraryReservation",
      entityId: reservation.id,
    });
    ok(res, reservation, 201);
  }),
);

router.get(
  "/reservations",
  asyncHandler(async (req, res) => {
    const isStaff = isAdmin(req) || req.user!.role === "LIBRARIAN";
    const data = await prisma.libraryReservation.findMany({
      where: isStaff ? {} : { studentId: req.user!.studentId ?? "__none__" },
      orderBy: { reservedAt: "desc" },
      include: {
        book: { select: { id: true, title: true, authors: true } },
        student: {
          select: { firstName: true, lastName: true, admissionNumber: true },
        },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/reservations/:id/cancel",
  asyncHandler(async (req, res) => {
    const reservation = await prisma.libraryReservation.findUnique({
      where: { id: param(req, 'id') },
      include: { student: { select: { userId: true } } },
    });
    if (!reservation) throw notFound("Reservation not found");
    if (
      !isAdmin(req) &&
      req.user!.role !== "LIBRARIAN" &&
      reservation.student.userId !== req.user!.id
    ) {
      throw forbidden("You can only cancel your own reservations");
    }
    const updated = await prisma.libraryReservation.update({
      where: { id: reservation.id },
      data: { status: "CANCELLED" },
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- Student portal
router.get(
  "/my",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId)
      throw forbidden("Only students have a library account");
    await refreshOverdue();
    const studentId = req.user!.studentId;
    const [loans, history, requests, reservations] = await Promise.all([
      prisma.libraryLoan.findMany({
        where: {
          borrowerId: studentId,
          status: { in: ["ON_LOAN", "OVERDUE"] },
        },
        orderBy: { dueAt: "asc" },
        include: {
          book: {
            select: {
              id: true,
              title: true,
              authors: true,
              coverImageUrl: true,
            },
          },
          copy: { select: { copyCode: true } },
          fine: true,
        },
      }),
      prisma.libraryLoan.findMany({
        where: { borrowerId: studentId, status: { in: ["RETURNED", "LOST"] } },
        orderBy: { returnedAt: "desc" },
        take: 50,
        include: {
          book: { select: { id: true, title: true, authors: true } },
          copy: { select: { copyCode: true } },
        },
      }),
      prisma.borrowRequest.findMany({
        where: { studentId },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { book: { select: { id: true, title: true } } },
      }),
      prisma.libraryReservation.findMany({
        where: { studentId, status: { in: ["WAITING", "READY"] } },
        include: { book: { select: { id: true, title: true } } },
      }),
    ]);
    ok(res, { loans, history, requests, reservations });
  }),
);

// ---------------------------------------------------------------- Dashboard & reports
router.get(
  "/dashboard",
  LIBRARY_VIEW,
  asyncHandler(async (_req, res) => {
    await refreshOverdue();
    const [
      titles,
      copies,
      available,
      onLoan,
      overdue,
      pendingRequests,
      pendingRenewals,
      digital,
      activeBorrowers,
      damaged,
      lost,
      reservations,
    ] = await Promise.all([
      prisma.libraryBook.count({ where: { isArchived: false } }),
      prisma.bookCopy.count(),
      prisma.bookCopy.count({ where: { status: "AVAILABLE" } }),
      prisma.libraryLoan.count({ where: { status: "ON_LOAN" } }),
      prisma.libraryLoan.count({ where: { status: "OVERDUE" } }),
      prisma.borrowRequest.count({ where: { status: "PENDING" } }),
      prisma.libraryRenewal.count({ where: { status: "PENDING" } }),
      prisma.digitalResource.count({ where: { status: "PUBLISHED" } }),
      prisma.libraryLoan.findMany({
        where: { status: { in: ["ON_LOAN", "OVERDUE"] } },
        distinct: ["borrowerId"],
        select: { borrowerId: true },
      }),
      prisma.bookCopy.count({ where: { status: "DAMAGED" } }),
      prisma.bookCopy.count({ where: { status: "LOST" } }),
      prisma.libraryReservation.count({
        where: { status: { in: ["WAITING", "READY"] } },
      }),
    ]);

    const since = new Date(Date.now() - 180 * 86400000);
    const loans = await prisma.libraryLoan.findMany({
      where: { issuedAt: { gte: since } },
      select: {
        issuedAt: true,
        bookId: true,
        book: { select: { title: true } },
      },
    });
    const monthly = new Map<string, number>();
    const popular = new Map<string, { title: string; count: number }>();
    for (const l of loans) {
      const key = l.issuedAt.toISOString().slice(0, 7);
      monthly.set(key, (monthly.get(key) ?? 0) + 1);
      const p = popular.get(l.bookId) ?? { title: l.book.title, count: 0 };
      p.count += 1;
      popular.set(l.bookId, p);
    }

    ok(res, {
      stats: {
        titles,
        copies,
        available,
        onLoan,
        overdue,
        pendingRequests,
        pendingRenewals,
        digital,
        activeBorrowers: activeBorrowers.length,
        damaged,
        lost,
        reservations,
      },
      monthlyBorrowing: [...monthly.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, count]) => ({ month, count })),
      popularTitles: [...popular.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    });
  }),
);

router.get(
  "/reports/:type",
  LIBRARY_VIEW,
  asyncHandler(async (req, res) => {
    await refreshOverdue();
    const type = param(req, 'type');
    switch (type) {
      case "catalog": {
        const data = await prisma.libraryBook.findMany({
          where: { isArchived: false },
          include: {
            category: { select: { name: true } },
            _count: { select: { copies: true, digitalResources: true } },
          },
          orderBy: { title: "asc" },
        });
        return ok(res, data);
      }
      case "inventory": {
        const data = await prisma.bookCopy.findMany({
          include: { book: { select: { title: true, catalogCode: true } } },
          orderBy: [{ bookId: "asc" }, { copyCode: "asc" }],
        });
        return ok(res, data);
      }
      case "available": {
        const data = await prisma.bookCopy.findMany({
          where: { status: "AVAILABLE" },
          include: { book: { select: { title: true, catalogCode: true } } },
        });
        return ok(res, data);
      }
      case "loans": {
        const data = await prisma.libraryLoan.findMany({
          where: { status: { in: ["ON_LOAN", "OVERDUE"] } },
          include: {
            book: { select: { title: true } },
            copy: { select: { copyCode: true } },
            borrower: {
              select: {
                firstName: true,
                lastName: true,
                admissionNumber: true,
              },
            },
          },
          orderBy: { dueAt: "asc" },
        });
        return ok(res, data);
      }
      case "overdue": {
        const data = await prisma.libraryLoan.findMany({
          where: { status: "OVERDUE" },
          include: {
            book: { select: { title: true } },
            copy: { select: { copyCode: true } },
            borrower: {
              select: {
                firstName: true,
                lastName: true,
                admissionNumber: true,
              },
            },
            fine: true,
          },
          orderBy: { dueAt: "asc" },
        });
        return ok(res, data);
      }
      case "lost-damaged": {
        const data = await prisma.bookCopy.findMany({
          where: { status: { in: ["LOST", "DAMAGED"] } },
          include: { book: { select: { title: true, catalogCode: true } } },
        });
        return ok(res, data);
      }
      case "digital": {
        const data = await prisma.digitalResource.findMany({
          include: {
            book: { select: { title: true } },
            _count: { select: { readingProgress: true } },
          },
          orderBy: { createdAt: "desc" },
        });
        return ok(res, data);
      }
      case "popular": {
        const grouped = await prisma.libraryLoan.groupBy({
          by: ["bookId"],
          _count: { _all: true },
          orderBy: { _count: { bookId: "desc" } },
          take: 25,
        });
        const books = await prisma.libraryBook.findMany({
          where: { id: { in: grouped.map((g) => g.bookId) } },
          select: { id: true, title: true, authors: true },
        });
        const map = new Map(books.map((b) => [b.id, b]));
        return ok(
          res,
          grouped.map((g) => ({
            book: map.get(g.bookId),
            loans: g._count._all,
          })),
        );
      }
      case "inventory-transactions": {
        const data = await prisma.libraryInventoryTransaction.findMany({
          orderBy: { createdAt: "desc" },
          take: 500,
          include: {
            copy: {
              select: { copyCode: true, book: { select: { title: true } } },
            },
          },
        });
        return ok(res, data);
      }
      default:
        throw notFound("Unknown report type");
    }
  }),
);

export default router;
