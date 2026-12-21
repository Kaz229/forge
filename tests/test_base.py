from forge import main


def test_main_affiche_la_version(capsys):
    main()
    assert "Forge" in capsys.readouterr().out
