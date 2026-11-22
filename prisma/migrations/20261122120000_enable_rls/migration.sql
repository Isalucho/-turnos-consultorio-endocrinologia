-- Habilita Row Level Security en todas las tablas del schema public.
-- Supabase expone `public` por su API REST (PostgREST) con la clave anon. Sin RLS, cualquiera con esa clave
-- podría leer o escribir User, Appointment y ClinicalNote. No se crean políticas a propósito: sin políticas,
-- los roles anon/authenticated no ven nada. La app no se ve afectada porque Prisma se conecta como `postgres`,
-- que tiene BYPASSRLS.
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PasswordResetToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkingHours" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BlockedDate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Appointment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ClinicalNote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ClinicalNoteRevision" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RateLimitHit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ClinicSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;
