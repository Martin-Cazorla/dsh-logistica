-- AlterTable
ALTER TABLE "products" ADD COLUMN     "height_cm" DECIMAL(8,1),
ADD COLUMN     "length_cm" DECIMAL(8,1),
ADD COLUMN     "width_cm" DECIMAL(8,1);

-- Medidas positivas cuando están cargadas.
ALTER TABLE "products" ADD CONSTRAINT "products_box_dimensions_positive"
  CHECK (
    ("length_cm" IS NULL OR "length_cm" > 0) AND
    ("width_cm" IS NULL OR "width_cm" > 0) AND
    ("height_cm" IS NULL OR "height_cm" > 0)
  );
