import { describe, expect, it } from "vitest";
import {
    capituloDe,
    resolveReceptorPorTipo,
    servicioAceptaPractica,
    type ReceptorLike,
} from "./resolveSectorReceptor";

const servicios: ReceptorLike[] = [
    { valor: "RAYOS", descripcion: "Rayos", prefijos: ["10"] },
    { valor: "ANAT", descripcion: "Anatomía Patológica", prefijos: ["40"] },
    { valor: "LAB", descripcion: "Laboratorio", prefijos: ["66"] },
];

describe("capituloDe", () => {
    it("usa IdPractica / 10000, no los dos primeros dígitos", () => {
        expect(capituloDe(100101)).toBe(10);
        expect(capituloDe(42123456)).toBe(4212);
    });
});

describe("servicioAceptaPractica", () => {
  const car: ReceptorLike = { valor: "CAR", descripcion: "Cardiología", prefijos: ["42"] };

    it("rechaza prácticas de otro capítulo", () => {
        expect(servicioAceptaPractica(car, 180101)).toBe(false);
        expect(servicioAceptaPractica(car, 420201)).toBe(true);
    });
});

describe("resolveReceptorPorTipo", () => {
    it("radiografía de tórax → Rayos (por prefijo de la práctica)", () => {
        expect(resolveReceptorPorTipo({ descripcion: "RADIOGRAFIA DE TORAX", idPractica: 100101 }, servicios)).toBe("RAYOS");
    });

    it("biopsia → Anatomía Patológica", () => {
        expect(resolveReceptorPorTipo({ descripcion: "BIOPSIA", idPractica: 400201 }, servicios)).toBe("ANAT");
    });

    it("práctica sin servicio asociado → vacío", () => {
        expect(resolveReceptorPorTipo({ descripcion: "OTRA COSA", idPractica: 990001 }, servicios)).toBe("");
    });
});
