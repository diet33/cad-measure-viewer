# NX Journal: x_t -> VRML (색상 포함) / STL 폴백
import os
import NXOpen
import NXOpen.UF

# VRML 출력 플래그
OUTPUT_MATERIALS = 2
OUTPUT_VRML_2 = 8


def export_xt_file(input_xt, output_path):
    theSession = NXOpen.Session.GetSession()
    uf = NXOpen.UF.UFSession.GetUFSession()

    input_xt = os.path.abspath(input_xt)
    output_path = os.path.abspath(output_path)

    if not os.path.isfile(input_xt):
        raise Exception("입력 파일 없음: " + input_xt)

    out_dir = os.path.dirname(output_path)
    if out_dir and not os.path.isdir(out_dir):
        os.makedirs(out_dir)

    markId = theSession.SetUndoMark(NXOpen.Session.MarkVisibility.Invisible, "import_xt")
    try:
        workPart = theSession.Parts.NewDisplay("xt_import", NXOpen.Part.Units.Millimeters)
    except Exception:
        workPart = theSession.Parts.Work

    body_list = uf.Ps.ImportData(input_xt)

    body_tags = []
    try:
        body_tags = list(body_list)
    except Exception:
        if body_list is not None:
            body_tags = [body_list]

    if len(body_tags) == 0:
        raise Exception("x_t에서 바디를 임포트하지 못했습니다.")

    base, ext = os.path.splitext(output_path)
    output_wrl = base + ".wrl"
    output_stl = base + ".stl"

    # VRML (재질/색상 포함)
    try:
        mode = OUTPUT_MATERIALS | OUTPUT_VRML_2
        uf.Std.CreateVrmlFile(output_wrl, 1.0, mode)
        if os.path.isfile(output_wrl) and os.path.getsize(output_wrl) > 200:
            theSession.DeleteUndoMark(markId, None)
            try:
                uf.Modl.DeleteList(body_list)
            except Exception:
                pass
            return output_wrl
    except Exception:
        pass

    # STL 폴백
    params = uf.Std.SetDefaultStlParams()
    stl_handle = uf.Std.OpenTextStlFile(output_stl, False)
    exported = 0
    for body in workPart.Bodies:
        try:
            if body.IsSolidBody:
                uf.Std.PutSolidInStlFile(stl_handle, body.Tag, params)
                exported += 1
            elif body.IsSheetBody:
                uf.Std.PutSheetsInStlFile(stl_handle, [body.Tag], params)
                exported += 1
        except Exception:
            pass
    uf.Std.CloseStlFile(stl_handle)

    theSession.DeleteUndoMark(markId, None)
    try:
        uf.Modl.DeleteList(body_list)
    except Exception:
        pass

    if os.path.isfile(output_stl) and os.path.getsize(output_stl) > 100:
        return output_stl

    raise Exception("x_t 변환 실패 (VRML/STL 생성 불가, 바디 %d개)" % len(body_tags))


def main():
    input_xt = os.environ.get("XT_INPUT", "")
    output_path = os.environ.get("XT_OUTPUT", "")

    if not input_xt or not output_path:
        raise Exception("XT_INPUT / XT_OUTPUT 환경변수가 필요합니다.")

    result = export_xt_file(input_xt, output_path)
    print("OK:" + result)


if __name__ == "__main__":
    main()