import { describe, expect, it } from "vitest";
import {
    capituloDe,
    mensajePracticasFueraDelServicio,
    resolveReceptorPorTipo,
    type ReceptorLike,
} from "./resolveSectorReceptor";

const servicios: ReceptorLike[] = [
    { valor: "RAYOS", descripcion: "Rayos", prefijos: ["10"] },
    { valor: "ANAT", descripcion: "Anatomía Patológica", prefijos: ["40"] },
    { valor: "LAB", descripcion: "Laboratorio", prefijos: ["66"] },
    { valor: "CAR", descripcion: "Cardiología", prefijos: ["17", "42"] },
    { valor: "ECO", descripcion: "Ecografía", prefijos: ["18"] },
];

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

    it("ecodoppler (capítulo 18) → Ecografía, no Cardiología por el nombre", () => {
        expect(
            resolveReceptorPorTipo(
                { descripcion: "ECODOPPLER CARDIACO - ECOCARDIOGRAMA DOPPLER", idPractica: 180101 },
                servicios,
            ),
        ).toBe("ECO");
    });
});

describe("capituloDe", () => {
    it("usa IdPractica / 10000", () => {
        expect(capituloDe(180101)).toBe(18);
        expect(capituloDe(100101)).toBe(10);
    });
});

describe("mensajePracticasFueraDelServicio", () => {
    it("rechaza ecodoppler contra CAR", () => {
        const msg = mensajePracticasFueraDelServicio("CAR", servicios, [
            { idPractica: 180101, descripcion: "ECODOPPLER CARDIACO" },
            { idPractica: 180202, descripcion: "ECODOPPLER DE VASOS DEL CUELLO" },
        ]);
        expect(msg).toMatch(/servicio destino \(CAR\)/);
        expect(msg).toMatch(/ECODOPPLER CARDIACO/);
    });

    it("acepta prácticas del mismo capítulo que el servicio", () => {
        expect(
            mensajePracticasFueraDelServicio("RAYOS", servicios, [
                { idPractica: 100101, descripcion: "RX TORAX" },
            ]),
        ).toBeNull();
    });
});
