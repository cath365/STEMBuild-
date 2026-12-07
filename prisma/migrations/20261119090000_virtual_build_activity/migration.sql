-- Additive: a project's virtual build can be assigned to a class and its progress recorded.
-- Adds one value to an enum; no existing rows or columns change.
ALTER TYPE "ActivityKind" ADD VALUE 'VIRTUAL_BUILD';
