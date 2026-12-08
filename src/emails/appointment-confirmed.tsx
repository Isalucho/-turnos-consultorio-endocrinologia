import { Body, Button, Container, Head, Heading, Html, Preview, Section, Text } from "@react-email/components";

import { CLINIC_NAME, emailStyles } from "./components";

type Props = {
  patientName: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  cancelUrl?: string;
  phones?: string[];
};

export default function AppointmentConfirmedEmail({
  patientName,
  dateLabel,
  startTime,
  endTime,
  cancelUrl,
  phones = [],
}: Props) {
  const phoneText = phones.length > 0 ? ` al ${phones.join(" / ")}` : "";

  return (
    <Html>
      <Head />
      <Preview>Tu turno quedó confirmado para el {dateLabel}</Preview>
      <Body style={emailStyles.body}>
        <Container style={emailStyles.container}>
          <Heading style={emailStyles.heading}>Turno confirmado</Heading>
          <Text style={emailStyles.text}>Hola {patientName},</Text>
          <Text style={emailStyles.text}>
            Tu turno en {CLINIC_NAME} fue confirmado con éxito. Estos son los detalles:
          </Text>
          <Section style={emailStyles.detailsBox}>
            <Text style={emailStyles.text}>
              <strong>Fecha:</strong> {dateLabel}
              <br />
              <strong>Horario:</strong> {startTime} a {endTime} hs
            </Text>
          </Section>
          {cancelUrl ? (
            <>
              <Text style={emailStyles.text}>Si no vas a poder venir, cancelalo así el horario queda libre:</Text>
              <Button href={cancelUrl} style={emailStyles.button}>
                Cancelar turno
              </Button>
              <Text style={emailStyles.text}>Para cambiarlo de día, cancelalo y sacá uno nuevo desde la página.</Text>
            </>
          ) : (
            <Text style={emailStyles.text}>Si necesitás cancelarlo o cambiarlo, comunicate con el consultorio{phoneText}.</Text>
          )}
          <Text style={emailStyles.footer}>{CLINIC_NAME}</Text>
        </Container>
      </Body>
    </Html>
  );
}
