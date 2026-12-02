import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { AgendaSlot } from "@/app/services/agendaService";
import SlotTurnoMenu from "./SlotTurnoMenu";

const ocupado: AgendaSlot = {
    hora: "10:00",
    sector: "CLINICA",
    estado: "OCUPADO",
    idTurno: 55,
    pacienteNombre: "PEREZ JUAN",
};

function abrir(slot: AgendaSlot, puedeAtender: boolean, onAction = vi.fn()) {
    render(
        <SlotTurnoMenu
            open
            x={10}
            y={10}
            slot={slot}
            puedeAtender={puedeAtender}
            onClose={() => undefined}
            onAction={onAction}
        />,
    );
    return onAction;
}

describe("SlotTurnoMenu · teleconsulta", () => {
    it("ofrece iniciar teleconsulta sin esperar la llegada del paciente", async () => {
        const onAction = abrir(ocupado, true);
        await userEvent.setup().click(screen.getByRole("button", { name: "Iniciar teleconsulta" }));
        expect(onAction).toHaveBeenCalledWith("teleconsulta", ocupado);
    });

    it("no la ofrece sin permiso de atender", () => {
        abrir(ocupado, false);
        expect(screen.queryByRole("button", { name: "Iniciar teleconsulta" })).toBeNull();
    });

    it("no la ofrece con el turno cerrado", () => {
        abrir({ ...ocupado, estado: "ATENDIDO", horaSalida: "10:30" }, true);
        expect(screen.queryByRole("button", { name: "Iniciar teleconsulta" })).toBeNull();
    });
});
