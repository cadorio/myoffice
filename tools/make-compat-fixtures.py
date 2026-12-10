#!/usr/bin/env python3
"""Gera os ficheiros de test/fixtures/compat: estruturas que o Microsoft Office grava e que
as bibliotecas comuns não produzem (fórmulas partilhadas, tabelas, caixas de texto, equações,
grupos, SmartArt…). Correr: python3 tools/make-compat-fixtures.py"""
import zipfile, os

OUT = os.path.join(os.path.dirname(__file__), '..', 'test', 'fixtures', 'compat')
os.makedirs(OUT, exist_ok=True)
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

def write(name, parts):
    with zipfile.ZipFile(os.path.join(OUT, name), 'w', zipfile.ZIP_DEFLATED) as z:
        for path, data in parts.items():
            z.writestr(path, data if path.endswith('.png') else HEAD + data)

def rels(items):
    return '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + ''.join(
        f'<Relationship Id="{i}" Type="{t}" Target="{p}"/>' for i, t, p in items) + '</Relationships>'

# ---------------------------------------------------------------- XLSX
NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + R + '"'
def c(ref, v=None, f=None, t=None, extra=''):
    a = f' t="{t}"' if t else ''
    inner = (f'<f{extra}>{f}</f>' if f is not None else '') + (f'<v>{v}</v>' if v is not None else '')
    return f'<c r="{ref}"{a}>{inner}</c>'
def row(n, cells): return f'<row r="{n}">' + ''.join(cells) + '</row>'

strings = ['Produto', 'Preço', 'Qtd', 'Total', 'Maçã', 'Pera', 'Uva', 'Figo', 'Kiwi']
sheet1 = f'<worksheet {NS}><sheetData>' + \
    row(1, [c('A1', 0, t='s'), c('B1', 1, t='s'), c('C1', 2, t='s'), c('D1', 3, t='s')]) + \
    ''.join(row(i + 2, [c(f'A{i+2}', i + 4, t='s'), c(f'B{i+2}', p), c(f'C{i+2}', q),
        c(f'D{i+2}', p * q, f='Vendas[[#This Row],[Preço]]*Vendas[[#This Row],[Qtd]]' if i == 0 else '', extra=' t="shared" ref="D2:D6" si="0"')])
        for i, (p, q) in enumerate([(1.5, 10), (2, 4), (3.25, 2), (4, 5), (0.5, 20)])) + \
    row(8, [c('A8', None), c('F8', None, f='SUM(Vendas[Total])'), c('G8', None, f='SUM(D:D)'), c('H8', None, f='Total_Vendas*Taxa_IVA'),
            c('I8', None, f='_xlfn.IFS(F8>50,"alto",TRUE,"baixo")'), c('J8', None, f='_xlfn.XLOOKUP("Uva",Vendas[Produto],Vendas[Total])'),
            c('K8', None, f="SUM('Outra folha'!A1:A3)"), c('L8', None, f='COUNTA(Vendas)')]) + \
    ''.join(row(10 + i, [c(f'A{10+i}', i + 1), c(f'B{10+i}', None, f='A10*2' if i == 0 else '', extra=' t="shared" ref="B10:B13" si="1"'),
                        c(f'C{10+i}', None, f='$A$10+A10' if i == 0 else '', extra=' t="shared" ref="C10:C13" si="2"')]) for i in range(4)) + \
    '</sheetData><tableParts count="1"><tablePart r:id="rT"/></tableParts></worksheet>'
sheet2 = f'<worksheet {NS}><sheetData>' + ''.join(row(i + 1, [c(f'A{i+1}', v)]) for i, v in enumerate([10, 20, 30])) + '</sheetData></worksheet>'
table = ('<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Vendas" displayName="Vendas" ref="A1:D6" totalsRowShown="0">'
         '<autoFilter ref="A1:D6"/><tableColumns count="4"><tableColumn id="1" name="Produto"/><tableColumn id="2" name="Preço"/>'
         '<tableColumn id="3" name="Qtd"/><tableColumn id="4" name="Total"/></tableColumns><tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/></table>')
write('excel.xlsx', {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>'
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
    '_rels/.rels': rels([('r1', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument', 'xl/workbook.xml')]),
    'xl/workbook.xml': f'<workbook {NS}><sheets><sheet name="Vendas 2026" sheetId="1" r:id="s1"/><sheet name="Outra folha" sheetId="2" r:id="s2"/></sheets>'
        '<definedNames><definedName name="Taxa_IVA">0.23</definedName><definedName name="Total_Vendas">\'Vendas 2026\'!$F$8</definedName>'
        '<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">\'Vendas 2026\'!$A$1:$D$6</definedName></definedNames></workbook>',
    'xl/_rels/workbook.xml.rels': rels([('s1', R + '/worksheet', 'worksheets/sheet1.xml'), ('s2', R + '/worksheet', 'worksheets/sheet2.xml'), ('ss', R + '/sharedStrings', 'sharedStrings.xml')]),
    'xl/worksheets/sheet1.xml': sheet1,
    'xl/worksheets/_rels/sheet1.xml.rels': rels([('rT', R + '/table', '../tables/table1.xml')]),
    'xl/worksheets/sheet2.xml': sheet2,
    'xl/tables/table1.xml': table,
    'xl/sharedStrings.xml': '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + ''.join(f'<si><t>{s}</t></si>' for s in strings) + '</sst>',
})

# ---------------------------------------------------------------- DOCX
W = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="' + R + '" '
     'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" '
     'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" '
     'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
     'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
     'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
     'xmlns:v="urn:schemas-microsoft-com:vml" mc:Ignorable="wps"')
def p(text, style=None, extra=''):
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ''
    return f'<w:p>{ppr}<w:r><w:t xml:space="preserve">{text}</w:t></w:r>{extra}</w:p>'
def run(text, rpr=''): return f'<w:r>{"<w:rPr>" + rpr + "</w:rPr>" if rpr else ""}<w:t xml:space="preserve">{text}</w:t></w:r>'
def tc(inner): return f'<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>{inner}</w:tc>'
def mr(t): return f'<m:r><m:t>{t}</m:t></m:r>'
textbox = ('<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
           '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
           '<wp:extent cx="2000000" cy="600000"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="1" name="Caixa 1"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
           '<wps:wsp><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>' + p('Texto dentro da caixa') + '</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>'
           '</a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape style="width:150pt;height:45pt"><v:textbox><w:txbxContent>' + p('Texto dentro da caixa') + '</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>')
equation = ('<w:p><m:oMathPara><m:oMath>' + mr('x=') + '<m:f><m:num>' + mr('-b±') + '<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>'
            + '<m:sSup><m:e>' + mr('b') + '</m:e><m:sup>' + mr('2') + '</m:sup></m:sSup>' + mr('-4ac') + '</m:e></m:rad></m:num><m:den>' + mr('2a') + '</m:den></m:f></m:oMath></m:oMathPara></w:p>')
field = ('<w:p>' + run('Veja ') + '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> HYPERLINK "https://www.ine.pt/" </w:instrText></w:r>'
         '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' + run('o site do INE') + '<w:r><w:fldChar w:fldCharType="end"/></w:r>' + run(' e a nota.')
         + '<w:r><w:rPr><w:rStyle w:val="EndnoteReference"/></w:rPr><w:endnoteReference w:id="1"/></w:r></w:p>')
toc = ('<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr><w:sdtContent>'
       '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> TOC \\o "1-3" \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
       '<w:hyperlink w:anchor="_Toc1"><w:r><w:t>Introdução ao estudo</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>3</w:t></w:r></w:hyperlink></w:p>'
       '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:sdtContent></w:sdt>')
nested = ('<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>'
          '<w:tr>' + tc(p('Exterior A')) + tc(p('Antes') + '<w:tbl><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr>' + tc(p('Interior 1')) + '</w:tr><w:tr>' + tc(p('Interior 2')) + '</w:tr></w:tbl>' + p('Depois')) + '</w:tr>'
          '<w:sdt><w:sdtPr/><w:sdtContent><w:tr>' + tc(p('Linha protegida')) + tc('<w:sdt><w:sdtContent>' + p('Célula protegida') + '</w:sdtContent></w:sdt>') + '</w:tr></w:sdtContent></w:sdt></w:tbl>')
body = (p('Capítulo 1 — Introdução', 'CapituloTese') + toc +
        f'<w:p>{run("Antes da caixa. ")}{textbox}{run("Depois da caixa.")}</w:p>' + equation + field + nested +
        f'<w:p>{run("Importante", "<w:rStyle w:val=\'Strong\'/>")}{run(" e ")}<w:r><w:sym w:font="Symbol" w:char="F061"/></w:r>{run(" = 0,05")}</w:p>' +
        '<w:sectPr><w:headerReference w:type="first" r:id="h1"/><w:headerReference w:type="default" r:id="h2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/><w:titlePg/></w:sectPr>')
styles = ('<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
          '<w:style w:type="paragraph" w:styleId="Ttulo1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>'
          '<w:style w:type="paragraph" w:customStyle="1" w:styleId="CapituloTese"><w:name w:val="Capítulo da tese"/><w:basedOn w:val="Ttulo1"/></w:style>'
          '<w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style></w:styles>')
endnotes = ('<w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:endnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:endnote>'
            '<w:endnote w:id="1"><w:p><w:r><w:t>Fonte: inquérito de 2025.</w:t></w:r></w:p></w:endnote></w:endnotes>')
hdr = lambda t: f'<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>{t}</w:t></w:r></w:p></w:hdr>'
WT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'
write('word.docx', {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
        f'<Override PartName="/word/document.xml" ContentType="{WT}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="{WT}styles+xml"/>'
        f'<Override PartName="/word/endnotes.xml" ContentType="{WT}endnotes+xml"/><Override PartName="/word/header1.xml" ContentType="{WT}header+xml"/><Override PartName="/word/header2.xml" ContentType="{WT}header+xml"/></Types>',
    '_rels/.rels': rels([('r1', R + '/officeDocument', 'word/document.xml')]),
    'word/document.xml': f'<w:document {W}><w:body>{body}</w:body></w:document>',
    'word/_rels/document.xml.rels': rels([('h1', R + '/header', 'header1.xml'), ('h2', R + '/header', 'header2.xml'), ('st', R + '/styles', 'styles.xml'), ('en', R + '/endnotes', 'endnotes.xml')]),
    'word/styles.xml': styles,
    'word/endnotes.xml': endnotes,
    'word/header1.xml': hdr('CAPA'),
    'word/header2.xml': hdr('Cabeçalho normal'),
})

# ---------------------------------------------------------------- PPTX
# Base feita com o python-pptx (diapositivo, gráfico nativo, grupo); o resto é acrescentado ao XML.
import io, re
from pptx import Presentation
from pptx.util import Emu
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
prs = Presentation()
prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)
slide = prs.slides.add_slide(prs.slide_layouts[6])
data = CategoryChartData(); data.categories = ['Norte', 'Centro', 'Sul']
data.add_series('2025', (12, 30, 18)); data.add_series('2026', (15, 28, 25))
gf = slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Emu(6096000), Emu(457200), Emu(5486400), Emu(3657600), data)
gf.chart.has_title = True; gf.chart.chart_title.text_frame.text = 'Vendas por região'
grp = slide.shapes.add_group_shape()
box = grp.shapes.add_textbox(Emu(1000), Emu(1000), Emu(2000), Emu(1000)); box.text_frame.text = 'Dentro do grupo'
buf = io.BytesIO(); prs.save(buf)
src = zipfile.ZipFile(buf)
parts = {n: src.read(n) for n in src.namelist()}
sx = parts['ppt/slides/slide1.xml'].decode()
# Grupo: espaço interno 0..4000 encaixado em 609600,3048000 com 1219200 × 609600 EMU (escala 304,8×).
sx = re.sub(r'<p:grpSpPr>.*?</p:grpSpPr>', '<p:grpSpPr><a:xfrm><a:off x="609600" y="3048000"/><a:ext cx="1219200" cy="609600"/><a:chOff x="0" y="0"/><a:chExt cx="4000" cy="2000"/></a:xfrm></p:grpSpPr>', sx, flags=re.S)
smart = ('<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="90" name="SmartArt"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>'
         '<p:xfrm><a:off x="609600" y="4267200"/><a:ext cx="4876800" cy="1828800"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram">'
         '<dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:r="' + R + '" r:dm="rDm" r:lo="rLo" r:qs="rQs" r:cs="rCs"/></a:graphicData></a:graphic></p:graphicFrame>')
alt = ('<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">'
       '<p:sp><p:nvSpPr><p:cNvPr id="91" name="Nova"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="4876800" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>'
       '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-PT" sz="2800"/><a:t>Forma em AlternateContent</a:t></a:r></a:p></p:txBody></p:sp></mc:Choice>'
       '<mc:Fallback><p:sp><p:nvSpPr><p:cNvPr id="92" name="Antiga"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="4876800" cy="914400"/></a:xfrm></p:spPr>'
       '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Forma em AlternateContent</a:t></a:r></a:p></p:txBody></p:sp></mc:Fallback></mc:AlternateContent>')
sx = sx.replace('</p:spTree>', smart + alt + '</p:spTree>')
parts['ppt/slides/slide1.xml'] = sx.encode()
rel = parts['ppt/slides/_rels/slide1.xml.rels'].decode()
rel = rel.replace('</Relationships>', ''.join(f'<Relationship Id="{i}" Type="{t}" Target="{p}"/>' for i, t, p in [
    ('rDm', R + '/diagramData', '../diagrams/data1.xml'), ('rLo', R + '/diagramLayout', '../diagrams/layout1.xml'),
    ('rQs', R + '/diagramQuickStyle', '../diagrams/quickStyle1.xml'), ('rCs', R + '/diagramColors', '../diagrams/colors1.xml'),
    ('rDd', 'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing', '../diagrams/drawing1.xml')]) + '</Relationships>')
parts['ppt/slides/_rels/slide1.xml.rels'] = rel.encode()
DG = 'xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
steps = ['Recolher dados', 'Analisar', 'Concluir']
parts['ppt/diagrams/data1.xml'] = (HEAD + f'<dgm:dataModel {DG}><dgm:ptLst><dgm:pt modelId="0" type="doc"/>' + ''.join(f'<dgm:pt modelId="{i+1}"><dgm:prSet/><dgm:spPr/><dgm:t><a:bodyPr/><a:p><a:r><a:t>{t}</a:t></a:r></a:p></dgm:t></dgm:pt>' for i, t in enumerate(steps)) +
    '</dgm:ptLst><dgm:extLst><a:ext uri="http://schemas.microsoft.com/office/drawing/2008/diagram"><dsp:dataModelExt xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" relId="rDd" minVer="http://schemas.openxmlformats.org/drawingml/2006/diagram"/></a:ext></dgm:extLst></dgm:dataModel>').encode()
for name, root in [('layout1', 'layoutDef'), ('quickStyle1', 'styleDef'), ('colors1', 'colorsDef')]:
    parts[f'ppt/diagrams/{name}.xml'] = (HEAD + f'<dgm:{root} {DG}/>').encode()
dsp = ''.join(f'<dsp:sp modelId="{{0000000{i}-0000-0000-0000-000000000000}}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr>'
              f'<dsp:spPr><a:xfrm><a:off x="{i*1645920}" y="457200"/><a:ext cx="1463040" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></dsp:spPr>'
              '<dsp:style><a:lnRef idx="2"><a:schemeClr val="lt1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></dsp:style>'
              f'<dsp:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-PT" sz="1600"/><a:t>{t}</a:t></a:r></a:p></dsp:txBody></dsp:sp>' for i, t in enumerate(steps))
parts['ppt/diagrams/drawing1.xml'] = (HEAD + '<dsp:drawing xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><dsp:spTree><dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>' + dsp + '</dsp:spTree></dsp:drawing>').encode()
ct = parts['[Content_Types].xml'].decode()
ct = ct.replace('</Types>', ''.join(f'<Override PartName="/ppt/diagrams/{n}.xml" ContentType="{t}"/>' for n, t in [
    ('data1', 'application/vnd.openxmlformats-officedocument.drawingml.diagramData+xml'), ('layout1', 'application/vnd.openxmlformats-officedocument.drawingml.diagramLayout+xml'),
    ('quickStyle1', 'application/vnd.openxmlformats-officedocument.drawingml.diagramStyle+xml'), ('colors1', 'application/vnd.openxmlformats-officedocument.drawingml.diagramColors+xml'),
    ('drawing1', 'application/vnd.ms-office.drawingml.diagramDrawing+xml')]) + '</Types>')
parts['[Content_Types].xml'] = ct.encode()
with zipfile.ZipFile(os.path.join(OUT, 'powerpoint.pptx'), 'w', zipfile.ZIP_DEFLATED) as z:
    for n, b in parts.items(): z.writestr(n, b)

print('ok')
