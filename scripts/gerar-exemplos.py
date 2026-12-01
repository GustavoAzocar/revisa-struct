"""Gera os PDFs sintéticos dos roteiros. Requer ReportLab 4.4.9 apenas para regenerar."""

from io import BytesIO
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A3, A4, landscape
from reportlab.pdfgen.canvas import Canvas


OUT = Path(__file__).resolve().parents[1] / "public" / "exemplos"
INK, MUTED, RULE, PAPER, RED = map(
    HexColor, ["#172539", "#475970", "#bdc9d7", "#edf1f6", "#9e2737"]
)


def text(pdf, x, y, value, size=13, *, color=INK, bold=False):
    pdf.setFillColor(color)
    pdf.setFont("Helvetica-Bold" if bold else "Helvetica", size)
    pdf.drawString(x, y, value)


def box(pdf, x, y, w, h, fill=PAPER, stroke=RULE):
    pdf.setFillColor(fill)
    pdf.setStrokeColor(stroke)
    pdf.setLineWidth(1)
    pdf.rect(x, y, w, h, stroke=1, fill=1)


def frame(pdf, size, code, title, rev, physical_page):
    w, h = size
    box(pdf, 32, 32, w - 64, h - 64, fill=white)
    text(pdf, 52, h - 62, "REVISASTRUCT  /  EXEMPLO SINTÉTICO", 11, color=RED, bold=True)
    text(pdf, 52, h - 99, title, 26, bold=True)
    text(pdf, 52, h - 124, f"{code}  /  {rev}", 12, color=MUTED)
    pdf.setStrokeColor(RULE)
    pdf.line(52, 72, w - 52, 72)
    text(pdf, 52, 50, "Material didático. Não usar como especificação de projeto.", 10, color=MUTED)
    text(pdf, w - 145, 50, f"Página {physical_page}", 10, color=MUTED)


def drawing(pdf, rev):
    size = landscape(A3)
    if rev == "R01":
        frame(pdf, size, "CAPA", "Reemissão da prancha de ancoragem", rev, "1 de 2")
        text(pdf, 52, 630, "A prancha E-01 está na página física 2.", 19, bold=True)
        text(pdf, 52, 597, "Esta capa foi inserida para o exercício de páginas pareadas.", 14, color=MUTED)
        pdf.showPage()
    frame(pdf, size, "E-01  /  CORTE B-B", "Prancha de ancoragem", rev, "1 de 1" if rev == "R00" else "2 de 2")
    box(pdf, 52, 265, 235, 264)
    text(pdf, 72, 503, "CONTEXTO", 12, color=MUTED, bold=True)
    text(pdf, 72, 470, "Apoio A", 18, bold=True)
    text(pdf, 72, 443, "Detalhe esquemático", 13, color=MUTED)
    text(pdf, 72, 298, "Área para uma nota livre", 12, color=MUTED)

    box(pdf, 450, 297, 484, 145)
    box(pdf, 700, 235, 234, 318)
    pdf.setStrokeColor(INK)
    pdf.setLineJoin(1)
    pdf.setLineWidth(5)
    path = pdf.beginPath()
    path.moveTo(472, 341)
    path.lineTo(860, 341)
    path.lineTo(860, 448)
    pdf.drawPath(path)
    text(pdf, 770, 518, "APOIO A", 13, color=MUTED, bold=True)
    pdf.setStrokeColor(RED)
    pdf.setLineWidth(1.2)
    pdf.line(699, 335, 699, 199)
    pdf.line(860, 328, 860, 199)
    pdf.line(691, 207, 868, 207)
    for x in (699, 860):
        pdf.line(x - 5, 202, x + 5, 212)
    cota = "Cota de ancoragem não informada" if rev == "R00" else "Cota de ancoragem: 250 mm"
    text(pdf, 624, 174, cota, 19, color=RED, bold=True)
    text(pdf, 450, 585, "CORTE B-B  /  SEM ESCALA", 15, bold=True)
    pdf.showPage()


def memory(pdf, rev):
    frame(pdf, A4, "MC-01", "Memória de cálculo", rev, "1 de 2")
    text(pdf, 52, 654, "1. Hipóteses e coeficientes", 21, bold=True)
    text(pdf, 52, 619, "Neste exemplo, o coeficiente deve coincidir com o", 13)
    text(pdf, 52, 599, "valor consolidado na Tabela 1.", 13)
    box(pdf, 52, 496, A4[0] - 104, 62)
    value = "1,20" if rev == "R00" else "1,25"
    text(pdf, 71, 520, f"Coeficiente de ajuste: {value}", 19, bold=True)
    text(pdf, 52, 451, "Os valores são fictícios e servem apenas para revisão.", 12, color=MUTED)
    pdf.showPage()

    frame(pdf, A4, "MC-01", "Memória de cálculo", rev, "2 de 2")
    text(pdf, 52, 654, "Tabela 1 - Quadro de valores", 21, bold=True)
    box(pdf, 52, 554, A4[0] - 104, 44)
    box(pdf, 52, 510, A4[0] - 104, 44, fill=white)
    pdf.line(438, 510, 438, 598)
    text(pdf, 69, 571, "Descrição", 13, bold=True)
    text(pdf, 458, 571, "Valor", 13, bold=True)
    text(pdf, 69, 526, "Coeficiente de ajuste", 14)
    text(pdf, 458, 526, "1,25", 14, bold=True)
    pdf.showPage()


def write_pdf(name, title, size, draw, rev):
    buffer = BytesIO()
    pdf = Canvas(buffer, pagesize=size, pageCompression=0, invariant=1)
    pdf.setTitle(f"{title} - {rev}")
    pdf.setAuthor("OpenStruct")
    pdf.setSubject("Exemplo sintético e redistribuível para treino no RevisaStruct")
    draw(pdf, rev)
    pdf.save()
    # Os streams e fontes padrão são ASCII. Troca só o comentário binário
    # opcional do cabeçalho por outro do mesmo tamanho, sem deslocar o xref.
    data = buffer.getvalue().replace(b"\n%\x93\x8c\x8b\x9e ", b"\n%demo ", 1)
    assert data.isascii()
    (OUT / f"{name}-{rev.lower()}.pdf").write_bytes(data)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for revision in ("R00", "R01"):
        write_pdf("prancha-ancoragem", "Prancha de ancoragem", landscape(A3), drawing, revision)
        write_pdf("memoria-coeficiente", "Memória de cálculo", A4, memory, revision)
