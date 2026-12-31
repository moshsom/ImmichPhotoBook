import io
import re
import unittest
from PIL import Image
from pydantic import ValidationError
from calendar_studio import CalendarDraft, CalendarPDF, month_grid, crop_for_print

def draft(**kwargs):
    return CalendarDraft(name="Family",year=2028,photos=[None]*12,**kwargs)

class CalendarTest(unittest.TestCase):
    def test_leap_year_and_week_start(self):
        self.assertEqual(sum(day>0 for row in month_grid(2028,2,"monday") for day in row),29)
        self.assertEqual(month_grid(2027,1,"sunday")[0].index(1),5)
        self.assertEqual(month_grid(2027,1,"monday")[0].index(1),4)
        self.assertEqual(len(month_grid(2020,8,"sunday")),6)

    def test_validation(self):
        for events in [{"2028-02-30":"Birthday"},{"2027-02-20":"Birthday"},{"2028-02-20":"x"*41}]:
            with self.assertRaises(ValidationError):
                draft(events=events)
        with self.assertRaises(ValidationError):
            CalendarDraft(name="Family",year=2028,photos=["../bad"]*12)
        with self.assertRaises(ValidationError):
            CalendarDraft(name="Family",year=2028,photos=[None]*11)

    def test_pdf_months(self):
        d=draft(events={"2028-02-29":"Birthday"},layout="left")
        pdf=CalendarPDF(d)
        for _ in range(12):pdf.add_month()
        data=pdf.finish()
        self.assertTrue(data.startswith(b"%PDF"))
        self.assertEqual(len(re.findall(rb"/Type /Page\b",data)),12)
        self.assertEqual(pdf.warnings,[])

    def test_original_resolution_preflight(self):
        img=Image.new("RGB",(600,400),"red")
        raw=io.BytesIO();img.save(raw,format="JPEG")
        cropped,dpi=crop_for_print(raw.getvalue(),288,144)
        self.assertEqual(dpi,150)
        with Image.open(cropped) as out:self.assertEqual(out.size,(600,300))
        pdf=CalendarPDF(draft())
        pdf.add_month(raw.getvalue())
        self.assertTrue(pdf.warnings[0].startswith("1:"))

    def test_incomplete_export_refused(self):
        pdf=CalendarPDF(draft())
        pdf.add_month()
        with self.assertRaises(ValueError):pdf.finish()

    def test_custom_theme_render_and_roundtrip(self):
        theme={"name":"Coastal","paper":"#e8f0ef","ink":"#263f43","font":"serif",
               "align":"center","italic":True,"preferred_layout":"gallery"}
        d=draft(custom_theme=theme)
        reopened=CalendarDraft.model_validate_json(d.model_dump_json())
        self.assertEqual(reopened.custom_theme.name,"Coastal")
        self.assertEqual(reopened.custom_theme.paper,"#e8f0ef")
        pdf=CalendarPDF(reopened)
        for _ in range(12):pdf.add_month()
        self.assertTrue(pdf.finish().startswith(b"%PDF"))
